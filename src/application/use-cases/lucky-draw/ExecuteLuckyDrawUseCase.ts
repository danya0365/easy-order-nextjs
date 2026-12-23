import type {
  LuckyDrawBudgetSnapshot,
  LuckyDrawCampaign,
  LuckyDrawDraw,
  LuckyDrawPrize,
  LuckyDrawRngMetadata,
  LuckyDrawWinner,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ILuckyDrawRepository, PersistLuckyDrawInput } from "@/src/application/repositories/ILuckyDrawRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import {
  isLuckyDrawOverBudget,
  luckyDrawPrizeTotalSatang,
  recommendLuckyDrawBudget,
} from "@/src/domain/services/lucky-draw-budget";
import { buildLuckyDrawPool } from "@/src/domain/services/lucky-draw-eligibility";
import {
  cryptoRandomInt,
  generateLuckyDrawClaimCode,
  weightedDrawWithoutReplacement,
  type RandomIntFn,
} from "@/src/domain/services/lucky-draw-draw";
import {
  dueMonthlyPeriods,
  manualPeriod,
} from "@/src/domain/services/lucky-draw-period";
import { LuckyDrawServiceError } from "./lucky-draw-errors";
import { LuckyDrawPeriodDataLoader } from "./lucky-draw-period-data";

export interface ExecuteLuckyDrawInput {
  shopId: string;
  campaignId: string;
  trigger: "manual" | "cron";
  actorId?: string | null;
  now?: Date;
  period?: {
    periodKey: string;
    periodStart: string;
    periodEnd: string;
    scheduledFor: string | null;
  };
  /** Test seam: deterministic RNG. Defaults to crypto.randomInt. */
  rng?: RandomIntFn;
}

export interface ExecuteLuckyDrawResult {
  draw: LuckyDrawDraw;
  winners: LuckyDrawWinner[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function flattenPrizeUnits(prizes: readonly LuckyDrawPrize[]): LuckyDrawPrize[] {
  const units: LuckyDrawPrize[] = [];
  for (const p of prizes) {
    for (let i = 0; i < Math.max(0, p.quantity); i++) units.push(p);
  }
  return units;
}

/** Execute one draw for a campaign/period. Server-side, atomic, idempotent. */
export class ExecuteLuckyDrawUseCase {
  private readonly loader: LuckyDrawPeriodDataLoader;

  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
    orders: IOrderRepository,
    payments: IOrderPaymentRepository,
    products: IProductRepository,
    menuItems: IMenuItemRepository,
    private readonly notifications?: NotificationService,
  ) {
    this.loader = new LuckyDrawPeriodDataLoader(
      orders,
      payments,
      products,
      menuItems,
    );
  }

  async execute(input: ExecuteLuckyDrawInput): Promise<ExecuteLuckyDrawResult> {
    const now = input.now ?? new Date();
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new LuckyDrawServiceError("not_found", "ไม่พบร้านค้า");
    if (!isLuckyDrawEffective(shop)) {
      throw new LuckyDrawServiceError(
        "module_disabled",
        "โมดูลลุ้นโชคลูกค้ายังไม่เปิดใช้งาน",
      );
    }
    const campaign = await this.luckyDraw.findCampaignById(
      input.shopId,
      input.campaignId,
    );
    if (!campaign) throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");
    if (campaign.status !== "active") {
      throw new LuckyDrawServiceError(
        "campaign_not_active",
        "แคมเปญยังไม่เปิดใช้งานหรือถูกหยุดไว้",
      );
    }

    const period = await this.resolvePeriod(campaign, input, now);

    // Idempotency: one draw per (campaign, periodKey).
    const existing = await this.luckyDraw.findDrawByPeriod(
      input.shopId,
      campaign.id,
      period.periodKey,
    );
    if (existing) {
      throw new LuckyDrawServiceError("already_drawn", "งวดนี้ถูกจับรางวัลแล้ว");
    }

    const data = await this.loader.load(
      input.shopId,
      period.periodStart,
      period.periodEnd,
      campaign.budgetConfig,
    );
    const pool = buildLuckyDrawPool(
      data.orders,
      campaign.eligibilityConfig,
      data.refundedOrderIds,
    );
    const recommendation = recommendLuckyDrawBudget(
      campaign.budgetConfig,
      data.moduleProfits,
    );
    const prizes = await this.luckyDraw.listPrizes(input.shopId, campaign.id);
    const prizeTotalSatang = luckyDrawPrizeTotalSatang(prizes);
    const missingCostQuantity = data.moduleProfits.reduce(
      (s, p) => s + p.missingCostQuantity,
      0,
    );
    const budgetSnapshot: LuckyDrawBudgetSnapshot = {
      mode: campaign.budgetConfig.mode,
      modules: campaign.budgetConfig.modules,
      ratioPercent: campaign.budgetConfig.ratioPercent,
      minSatang: campaign.budgetConfig.minSatang,
      maxSatang: campaign.budgetConfig.maxSatang,
      moduleRows: recommendation.moduleRows,
      recommendedBudgetSatang: recommendation.recommendedBudgetSatang,
      prizeTotalSatang,
      overBudget: isLuckyDrawOverBudget(
        prizeTotalSatang,
        recommendation.recommendedBudgetSatang,
      ),
      overrideReason: campaign.budgetConfig.overrideReason ?? null,
      estimatedCostPercents: campaign.budgetConfig.estimatedCostPercents ?? {},
      missingCostQuantity,
    };
    const nowIso = now.toISOString();
    const candidates: PersistLuckyDrawInput["candidates"] = pool.entries.map(
      (e) => ({
        customerId: e.customerId,
        orderId: e.orderId,
        lineKind: e.lineKind,
        spendSatang: e.spendSatang,
        ticketCount: e.tickets,
      }),
    );

    if (pool.entries.length === 0 || pool.totalTickets === 0) {
      const persisted = await this.luckyDraw.persistDraw({
        shopId: input.shopId,
        campaignId: campaign.id,
        periodKey: period.periodKey,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        scheduledFor: period.scheduledFor,
        status: "skipped_no_entries",
        trigger: input.trigger,
        drawnAt: nowIso,
        drawnBy: input.actorId ?? null,
        candidateCount: 0,
        eligibleOrderCount: pool.eligibleOrderCount,
        anonymousEligibleOrders: pool.anonymousEligibleOrders,
        totalTickets: 0,
        budgetSnapshot,
        profitSnapshot: data.profitSnapshot,
        rngMetadata: null,
        candidates: [],
        winners: [],
      });
      if (!persisted) {
        throw new LuckyDrawServiceError("already_drawn", "งวดนี้ถูกจับรางวัลแล้ว");
      }
      await this.notifications?.notifyShopOwner(input.shopId, {
        type: "lucky_draw_skipped",
        title: `ไม่ได้จับรางวัล: ${campaign.title}`,
        body: "ไม่มีออเดอร์ที่มีสิทธิ์ในรอบนี้ ระบบบันทึกเป็นงวดที่ข้ามไปแล้ว",
        linkUrl: `/shop/lucky-draw/${campaign.id}`,
      });
      return persisted;
    }

    const units = flattenPrizeUnits(prizes);
    const picks = weightedDrawWithoutReplacement(
      pool.entries.map((e) => ({
        key: e.customerKey,
        weight: e.tickets,
        customerId: e.customerId,
        customerPhone: e.customerPhone,
        customerName: e.customerName,
        orderId: e.orderId,
      })),
      units.length,
      input.rng ?? cryptoRandomInt,
    );
    const claimDeadlineAt = new Date(
      now.getTime() + campaign.claimDeadlineDays * DAY_MS,
    ).toISOString();
    const rngMetadata: LuckyDrawRngMetadata = {
      algorithm: "crypto.randomInt",
      candidateCount: pool.entries.length,
      prizeUnitCount: units.length,
      drawOrder: picks.map((p, i) => ({
        customerKey: p.key,
        weightAtDraw: p.weightAtDraw,
        prizeId: units[i].id,
        prizeName: units[i].name,
      })),
    };
    const winners: PersistLuckyDrawInput["winners"] = picks.map((p, i) => ({
      prizeId: units[i].id,
      customerId: p.sample.customerId,
      customerNameSnapshot:
        p.sample.customerName?.trim() || (p.sample.customerPhone ? null : "ลูกค้า"),
      customerPhoneSnapshot: p.sample.customerPhone,
      ticketCount: p.weightAtDraw,
      claimCode: generateLuckyDrawClaimCode(),
      claimDeadlineAt,
    }));

    const persisted = await this.luckyDraw.persistDraw({
      shopId: input.shopId,
      campaignId: campaign.id,
      periodKey: period.periodKey,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      scheduledFor: period.scheduledFor,
      status: "drawn",
      trigger: input.trigger,
      drawnAt: nowIso,
      drawnBy: input.actorId ?? null,
      candidateCount: pool.entries.length,
      eligibleOrderCount: pool.eligibleOrderCount,
      anonymousEligibleOrders: pool.anonymousEligibleOrders,
      totalTickets: pool.totalTickets,
      budgetSnapshot,
      profitSnapshot: data.profitSnapshot,
      rngMetadata,
      candidates,
      winners,
    });
    if (!persisted) {
      throw new LuckyDrawServiceError("already_drawn", "งวดนี้ถูกจับรางวัลแล้ว");
    }
    await this.notifications?.notifyShopOwner(input.shopId, {
      type: "lucky_draw_drawn",
      title: `จับรางวัลแล้ว: ${campaign.title}`,
      body: `มีผู้โชคดี ${persisted.winners.length} รางวัล จากผู้มีสิทธิ์ ${pool.entries.length} รายการ`,
      linkUrl: `/shop/lucky-draw/${campaign.id}`,
    });
    return persisted;
  }

  private async resolvePeriod(
    campaign: LuckyDrawCampaign,
    input: ExecuteLuckyDrawInput,
    now: Date,
  ): Promise<{
    periodKey: string;
    periodStart: string;
    periodEnd: string;
    scheduledFor: string | null;
  }> {
    if (input.period) return input.period;
    if (campaign.scheduleType === "manual") {
      return manualPeriod(campaign, now);
    }
    const due = dueMonthlyPeriods(campaign, now);
    for (const d of due) {
      const existing = await this.luckyDraw.findDrawByPeriod(
        input.shopId,
        campaign.id,
        d.periodKey,
      );
      if (!existing) {
        return {
          periodKey: d.periodKey,
          periodStart: d.periodStart,
          periodEnd: d.periodEnd,
          scheduledFor: d.scheduledFor,
        };
      }
    }
    if (due.length > 0) {
      throw new LuckyDrawServiceError("already_drawn", "งวดนี้ถูกจับรางวัลแล้ว");
    }
    throw new LuckyDrawServiceError(
      "invalid_input",
      "ยังไม่ถึงกำหนดจับรางวัลรายเดือน",
    );
  }
}
