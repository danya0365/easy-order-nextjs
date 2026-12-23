import "server-only";

import { and, asc, count, desc, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { db, schema } from "@/src/infrastructure/db/client";
import type {
  LuckyDrawBudgetConfig,
  LuckyDrawBudgetSnapshot,
  LuckyDrawCampaign,
  LuckyDrawCampaignStatus,
  LuckyDrawCampaignSummary,
  LuckyDrawDraw,
  LuckyDrawDrawCandidate,
  LuckyDrawEligibilityConfig,
  LuckyDrawModule,
  LuckyDrawPrize,
  LuckyDrawProfitSnapshot,
  LuckyDrawRngMetadata,
  LuckyDrawScheduleConfig,
  LuckyDrawWinner,
  LuckyDrawWinnerStatus,
  LuckyDrawWinnerView,
} from "@/src/domain/entities";
import type {
  CreateLuckyDrawCampaignInput,
  ILuckyDrawRepository,
  LuckyDrawPrizeInput,
  PersistLuckyDrawInput,
  UpdateLuckyDrawCampaignInput,
  UpdateLuckyDrawWinnerInput,
} from "@/src/application/repositories/ILuckyDrawRepository";

type CampaignRow = typeof schema.luckyDrawCampaigns.$inferSelect;
type PrizeRow = typeof schema.luckyDrawPrizes.$inferSelect;
type DrawRow = typeof schema.luckyDrawDraws.$inferSelect;
type CandidateRow = typeof schema.luckyDrawDrawCandidates.$inferSelect;
type WinnerRow = typeof schema.luckyDrawWinners.$inferSelect;

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function jsonOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function toCampaign(r: CampaignRow): LuckyDrawCampaign {
  return {
    id: r.id,
    shopId: r.shopId,
    title: r.title,
    description: r.description,
    status: r.status,
    scheduleType: r.scheduleType,
    scheduleConfig: parseJson<LuckyDrawScheduleConfig>(r.scheduleConfig, {}),
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    eligibilityConfig: parseJson<LuckyDrawEligibilityConfig>(
      r.eligibilityConfig,
      {
        modules: [],
        ticketBasis: "per_order",
        stepSatang: 10000,
        maxTicketsPerCustomer: 20,
      },
    ),
    budgetConfig: parseJson<LuckyDrawBudgetConfig>(r.budgetConfig, {
      mode: "combined",
      modules: [],
      ratioPercent: 5,
      minSatang: 0,
      maxSatang: 0,
    }),
    claimDeadlineDays: r.claimDeadlineDays,
    announcePublicly: r.announcePublicly,
    rulesLockedAt: r.rulesLockedAt,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toPrize(r: PrizeRow): LuckyDrawPrize {
  return {
    id: r.id,
    shopId: r.shopId,
    campaignId: r.campaignId,
    rank: r.rank,
    name: r.name,
    description: r.description,
    quantity: r.quantity,
    valueSatang: r.valueSatang,
    sortOrder: r.sortOrder,
    createdAt: r.createdAt,
  };
}

function toDraw(r: DrawRow): LuckyDrawDraw {
  return {
    id: r.id,
    shopId: r.shopId,
    campaignId: r.campaignId,
    periodKey: r.periodKey,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    scheduledFor: r.scheduledFor,
    status: r.status,
    trigger: r.trigger,
    drawnAt: r.drawnAt,
    drawnBy: r.drawnBy,
    candidateCount: r.candidateCount,
    eligibleOrderCount: r.eligibleOrderCount,
    anonymousEligibleOrders: r.anonymousEligibleOrders,
    totalTickets: r.totalTickets,
    budgetSnapshot: parseJson<LuckyDrawBudgetSnapshot | null>(
      r.budgetSnapshot,
      null,
    ),
    profitSnapshot: parseJson<LuckyDrawProfitSnapshot | null>(
      r.profitSnapshot,
      null,
    ),
    rngMetadata: parseJson<LuckyDrawRngMetadata | null>(r.rngMetadata, null),
    voidedAt: r.voidedAt,
    voidedBy: r.voidedBy,
    voidReason: r.voidReason,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toCandidate(r: CandidateRow): LuckyDrawDrawCandidate {
  return {
    id: r.id,
    drawId: r.drawId,
    shopId: r.shopId,
    customerId: r.customerId,
    orderId: r.orderId,
    lineKind: r.lineKind as LuckyDrawModule,
    spendSatang: r.spendSatang,
    ticketCount: r.ticketCount,
    createdAt: r.createdAt,
  };
}

function toWinner(r: WinnerRow): LuckyDrawWinner {
  return {
    id: r.id,
    shopId: r.shopId,
    drawId: r.drawId,
    campaignId: r.campaignId,
    prizeId: r.prizeId,
    customerId: r.customerId,
    customerNameSnapshot: r.customerNameSnapshot,
    customerPhoneSnapshot: r.customerPhoneSnapshot,
    ticketCount: r.ticketCount,
    claimCode: r.claimCode,
    status: r.status as LuckyDrawWinnerStatus,
    notifiedAt: r.notifiedAt,
    notifiedBy: r.notifiedBy,
    claimDeadlineAt: r.claimDeadlineAt,
    claimedAt: r.claimedAt,
    claimedBy: r.claimedBy,
    claimNote: r.claimNote,
    createdAt: r.createdAt,
  };
}

const WINNER_VIEW_COLUMNS = {
  winner: schema.luckyDrawWinners,
  campaignTitle: schema.luckyDrawCampaigns.title,
  announcePublicly: schema.luckyDrawCampaigns.announcePublicly,
  prizeName: schema.luckyDrawPrizes.name,
  prizeValueSatang: schema.luckyDrawPrizes.valueSatang,
  drawPeriodKey: schema.luckyDrawDraws.periodKey,
  drawStatus: schema.luckyDrawDraws.status,
} as const;

type WinnerJoined = {
  winner: WinnerRow;
  campaignTitle: string;
  announcePublicly: boolean;
  prizeName: string;
  prizeValueSatang: number;
  drawPeriodKey: string;
  drawStatus: string;
};

function toWinnerView(r: WinnerJoined): LuckyDrawWinnerView {
  return {
    ...toWinner(r.winner),
    campaignTitle: r.campaignTitle,
    prizeName: r.prizeName,
    prizeValueSatang: r.prizeValueSatang,
    drawPeriodKey: r.drawPeriodKey,
    drawStatus: r.drawStatus as LuckyDrawWinnerView["drawStatus"],
    announcePublicly: r.announcePublicly,
  };
}

function winnerJoinQuery() {
  return db
    .select(WINNER_VIEW_COLUMNS)
    .from(schema.luckyDrawWinners)
    .innerJoin(
      schema.luckyDrawCampaigns,
      eq(schema.luckyDrawWinners.campaignId, schema.luckyDrawCampaigns.id),
    )
    .innerJoin(
      schema.luckyDrawPrizes,
      eq(schema.luckyDrawWinners.prizeId, schema.luckyDrawPrizes.id),
    )
    .innerJoin(
      schema.luckyDrawDraws,
      eq(schema.luckyDrawWinners.drawId, schema.luckyDrawDraws.id),
    );
}

export class DrizzleLuckyDrawRepository implements ILuckyDrawRepository {
  // --- Campaigns ---

  async createCampaign(
    input: CreateLuckyDrawCampaignInput,
  ): Promise<LuckyDrawCampaign> {
    const [r] = await db
      .insert(schema.luckyDrawCampaigns)
      .values({
        shopId: input.shopId,
        title: input.title,
        description: input.description ?? null,
        status: "draft",
        scheduleType: input.scheduleType,
        scheduleConfig: JSON.stringify(input.scheduleConfig),
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        eligibilityConfig: JSON.stringify(input.eligibilityConfig),
        budgetConfig: JSON.stringify(input.budgetConfig),
        claimDeadlineDays: input.claimDeadlineDays,
        announcePublicly: input.announcePublicly,
        createdBy: input.createdBy ?? null,
      })
      .returning();
    return toCampaign(r);
  }

  async findCampaignById(
    shopId: string,
    id: string,
  ): Promise<LuckyDrawCampaign | null> {
    const r = await db.query.luckyDrawCampaigns.findFirst({
      where: and(
        eq(schema.luckyDrawCampaigns.shopId, shopId),
        eq(schema.luckyDrawCampaigns.id, id),
      ),
    });
    return r ? toCampaign(r) : null;
  }

  async listCampaignsByShop(shopId: string): Promise<LuckyDrawCampaign[]> {
    const rows = await db.query.luckyDrawCampaigns.findMany({
      where: eq(schema.luckyDrawCampaigns.shopId, shopId),
      orderBy: [desc(schema.luckyDrawCampaigns.createdAt)],
    });
    return rows.map(toCampaign);
  }

  async listActiveCampaignsByShop(
    shopId: string,
  ): Promise<LuckyDrawCampaign[]> {
    const rows = await db.query.luckyDrawCampaigns.findMany({
      where: and(
        eq(schema.luckyDrawCampaigns.shopId, shopId),
        eq(schema.luckyDrawCampaigns.status, "active"),
      ),
      orderBy: [desc(schema.luckyDrawCampaigns.createdAt)],
    });
    return rows.map(toCampaign);
  }

  async listActiveMonthlyCampaigns(): Promise<LuckyDrawCampaign[]> {
    const rows = await db.query.luckyDrawCampaigns.findMany({
      where: and(
        eq(schema.luckyDrawCampaigns.status, "active"),
        eq(schema.luckyDrawCampaigns.scheduleType, "monthly"),
      ),
      orderBy: [asc(schema.luckyDrawCampaigns.createdAt)],
    });
    return rows.map(toCampaign);
  }

  async updateCampaign(
    shopId: string,
    id: string,
    input: UpdateLuckyDrawCampaignInput,
  ): Promise<LuckyDrawCampaign | null> {
    const [r] = await db
      .update(schema.luckyDrawCampaigns)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.scheduleType !== undefined
          ? { scheduleType: input.scheduleType }
          : {}),
        ...(input.scheduleConfig !== undefined
          ? { scheduleConfig: JSON.stringify(input.scheduleConfig) }
          : {}),
        ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
        ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
        ...(input.eligibilityConfig !== undefined
          ? { eligibilityConfig: JSON.stringify(input.eligibilityConfig) }
          : {}),
        ...(input.budgetConfig !== undefined
          ? { budgetConfig: JSON.stringify(input.budgetConfig) }
          : {}),
        ...(input.claimDeadlineDays !== undefined
          ? { claimDeadlineDays: input.claimDeadlineDays }
          : {}),
        ...(input.announcePublicly !== undefined
          ? { announcePublicly: input.announcePublicly }
          : {}),
        ...(input.rulesLockedAt !== undefined
          ? { rulesLockedAt: input.rulesLockedAt }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.luckyDrawCampaigns.shopId, shopId),
          eq(schema.luckyDrawCampaigns.id, id),
        ),
      )
      .returning();
    return r ? toCampaign(r) : null;
  }

  async setCampaignStatus(
    shopId: string,
    id: string,
    status: LuckyDrawCampaignStatus,
    opts?: { rulesLockedAt?: string | null },
  ): Promise<LuckyDrawCampaign | null> {
    const [r] = await db
      .update(schema.luckyDrawCampaigns)
      .set({
        status,
        ...(opts?.rulesLockedAt !== undefined
          ? { rulesLockedAt: opts.rulesLockedAt }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.luckyDrawCampaigns.shopId, shopId),
          eq(schema.luckyDrawCampaigns.id, id),
        ),
      )
      .returning();
    return r ? toCampaign(r) : null;
  }

  async listCampaignSummaries(
    shopId: string,
  ): Promise<LuckyDrawCampaignSummary[]> {
    const campaigns = await this.listCampaignsByShop(shopId);
    if (campaigns.length === 0) return [];
    const ids = campaigns.map((c) => c.id);
    const [prizes, drawCounts, winnerCounts] = await Promise.all([
      db
        .select()
        .from(schema.luckyDrawPrizes)
        .where(eq(schema.luckyDrawPrizes.shopId, shopId)),
      db
        .select({
          campaignId: schema.luckyDrawDraws.campaignId,
          n: count(),
        })
        .from(schema.luckyDrawDraws)
        .where(
          and(
            eq(schema.luckyDrawDraws.shopId, shopId),
            inArray(schema.luckyDrawDraws.campaignId, ids),
          ),
        )
        .groupBy(schema.luckyDrawDraws.campaignId),
      db
        .select({
          campaignId: schema.luckyDrawWinners.campaignId,
          n: count(),
        })
        .from(schema.luckyDrawWinners)
        .where(
          and(
            eq(schema.luckyDrawWinners.shopId, shopId),
            inArray(schema.luckyDrawWinners.campaignId, ids),
          ),
        )
        .groupBy(schema.luckyDrawWinners.campaignId),
    ]);
    const prizeByCampaign = new Map<string, { count: number; total: number }>();
    for (const p of prizes) {
      const cur = prizeByCampaign.get(p.campaignId) ?? { count: 0, total: 0 };
      cur.count += p.quantity;
      cur.total += p.valueSatang * p.quantity;
      prizeByCampaign.set(p.campaignId, cur);
    }
    const drawMap = new Map(drawCounts.map((d) => [d.campaignId, d.n]));
    const winnerMap = new Map(winnerCounts.map((d) => [d.campaignId, d.n]));
    return campaigns.map((campaign) => {
      const pc = prizeByCampaign.get(campaign.id) ?? { count: 0, total: 0 };
      return {
        campaign,
        prizeCount: pc.count,
        prizeTotalSatang: pc.total,
        drawCount: drawMap.get(campaign.id) ?? 0,
        winnerCount: winnerMap.get(campaign.id) ?? 0,
      };
    });
  }

  // --- Prizes ---

  async listPrizes(
    shopId: string,
    campaignId: string,
  ): Promise<LuckyDrawPrize[]> {
    const rows = await db.query.luckyDrawPrizes.findMany({
      where: and(
        eq(schema.luckyDrawPrizes.shopId, shopId),
        eq(schema.luckyDrawPrizes.campaignId, campaignId),
      ),
      orderBy: [
        asc(schema.luckyDrawPrizes.sortOrder),
        asc(schema.luckyDrawPrizes.createdAt),
      ],
    });
    return rows.map(toPrize);
  }

  async replacePrizes(
    shopId: string,
    campaignId: string,
    prizes: LuckyDrawPrizeInput[],
  ): Promise<LuckyDrawPrize[]> {
    return db.transaction(async (tx) => {
      await tx
        .delete(schema.luckyDrawPrizes)
        .where(
          and(
            eq(schema.luckyDrawPrizes.shopId, shopId),
            eq(schema.luckyDrawPrizes.campaignId, campaignId),
          ),
        );
      if (prizes.length === 0) return [];
      const inserted = await tx
        .insert(schema.luckyDrawPrizes)
        .values(
          prizes.map((p, i) => ({
            shopId,
            campaignId,
            rank: p.rank ?? i + 1,
            name: p.name,
            description: p.description ?? null,
            quantity: p.quantity,
            valueSatang: p.valueSatang,
            sortOrder: p.sortOrder ?? i,
          })),
        )
        .returning();
      return inserted.sort(
        (a, b) =>
          a.sortOrder - b.sortOrder ||
          a.createdAt.localeCompare(b.createdAt) ||
          a.id.localeCompare(b.id),
      ).map(toPrize);
    });
  }

  // --- Draws ---

  async findDrawByPeriod(
    shopId: string,
    campaignId: string,
    periodKey: string,
  ): Promise<LuckyDrawDraw | null> {
    const r = await db.query.luckyDrawDraws.findFirst({
      where: and(
        eq(schema.luckyDrawDraws.shopId, shopId),
        eq(schema.luckyDrawDraws.campaignId, campaignId),
        eq(schema.luckyDrawDraws.periodKey, periodKey),
      ),
    });
    return r ? toDraw(r) : null;
  }

  async listDrawsByCampaign(
    shopId: string,
    campaignId: string,
  ): Promise<LuckyDrawDraw[]> {
    const rows = await db.query.luckyDrawDraws.findMany({
      where: and(
        eq(schema.luckyDrawDraws.shopId, shopId),
        eq(schema.luckyDrawDraws.campaignId, campaignId),
      ),
      orderBy: [
        desc(schema.luckyDrawDraws.periodStart),
        desc(schema.luckyDrawDraws.createdAt),
      ],
    });
    return rows.map(toDraw);
  }

  async findDrawById(shopId: string, id: string): Promise<LuckyDrawDraw | null> {
    const r = await db.query.luckyDrawDraws.findFirst({
      where: and(
        eq(schema.luckyDrawDraws.shopId, shopId),
        eq(schema.luckyDrawDraws.id, id),
      ),
    });
    return r ? toDraw(r) : null;
  }

  async persistDraw(
    input: PersistLuckyDrawInput,
  ): Promise<{ draw: LuckyDrawDraw; winners: LuckyDrawWinner[] } | null> {
    const drawId = nanoid();
    try {
      return await db.transaction(async (tx) => {
        const [drawRow] = await tx
          .insert(schema.luckyDrawDraws)
          .values({
            id: drawId,
            shopId: input.shopId,
            campaignId: input.campaignId,
            periodKey: input.periodKey,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            scheduledFor: input.scheduledFor,
            status: input.status,
            trigger: input.trigger,
            drawnAt: input.drawnAt,
            drawnBy: input.drawnBy,
            candidateCount: input.candidateCount,
            eligibleOrderCount: input.eligibleOrderCount,
            anonymousEligibleOrders: input.anonymousEligibleOrders,
            totalTickets: input.totalTickets,
            budgetSnapshot: jsonOrNull(input.budgetSnapshot),
            profitSnapshot: jsonOrNull(input.profitSnapshot),
            rngMetadata: jsonOrNull(input.rngMetadata),
          })
          .returning();

        if (input.candidates.length > 0) {
          await tx.insert(schema.luckyDrawDrawCandidates).values(
            input.candidates.map((c) => ({
              drawId,
              shopId: input.shopId,
              customerId: c.customerId,
              orderId: c.orderId,
              lineKind: c.lineKind,
              spendSatang: c.spendSatang,
              ticketCount: c.ticketCount,
            })),
          );
        }

        const winnerRows: WinnerRow[] = [];
        if (input.winners.length > 0) {
          const inserted = await tx
            .insert(schema.luckyDrawWinners)
            .values(
              input.winners.map((w) => ({
                shopId: input.shopId,
                drawId,
                campaignId: input.campaignId,
                prizeId: w.prizeId,
                customerId: w.customerId,
                customerNameSnapshot: w.customerNameSnapshot,
                customerPhoneSnapshot: w.customerPhoneSnapshot,
                ticketCount: w.ticketCount,
                claimCode: w.claimCode,
                status: "pending_notify" as const,
                claimDeadlineAt: w.claimDeadlineAt,
              })),
            )
            .returning();
          winnerRows.push(...inserted);
        }
        return { draw: toDraw(drawRow), winners: winnerRows.map(toWinner) };
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/UNIQUE/i.test(msg)) return null;
      throw e;
    }
  }

  async listCandidates(
    shopId: string,
    drawId: string,
  ): Promise<LuckyDrawDrawCandidate[]> {
    const rows = await db.query.luckyDrawDrawCandidates.findMany({
      where: and(
        eq(schema.luckyDrawDrawCandidates.shopId, shopId),
        eq(schema.luckyDrawDrawCandidates.drawId, drawId),
      ),
      orderBy: [asc(schema.luckyDrawDrawCandidates.createdAt)],
    });
    return rows.map(toCandidate);
  }

  async voidDraw(
    shopId: string,
    drawId: string,
    input: { voidedAt: string; voidedBy: string | null; voidReason: string },
  ): Promise<LuckyDrawDraw | null> {
    return db.transaction(async (tx) => {
      const [r] = await tx
        .update(schema.luckyDrawDraws)
        .set({
          status: "voided",
          voidedAt: input.voidedAt,
          voidedBy: input.voidedBy,
          voidReason: input.voidReason,
          updatedAt: input.voidedAt,
        })
        .where(
          and(
            eq(schema.luckyDrawDraws.shopId, shopId),
            eq(schema.luckyDrawDraws.id, drawId),
          ),
        )
        .returning();
      if (!r) return null;
      await tx
        .update(schema.luckyDrawWinners)
        .set({ status: "forfeited" })
        .where(
          and(
            eq(schema.luckyDrawWinners.shopId, shopId),
            eq(schema.luckyDrawWinners.drawId, drawId),
            inArray(schema.luckyDrawWinners.status, [
              "pending_notify",
              "notified",
            ]),
          ),
        );
      return toDraw(r);
    });
  }

  // --- Winners ---

  async listWinnerViewsByDraw(
    shopId: string,
    drawId: string,
  ): Promise<LuckyDrawWinnerView[]> {
    const rows = await winnerJoinQuery()
      .where(
        and(
          eq(schema.luckyDrawWinners.shopId, shopId),
          eq(schema.luckyDrawWinners.drawId, drawId),
        ),
      )
      .orderBy(
        asc(schema.luckyDrawWinners.createdAt),
        asc(schema.luckyDrawWinners.id),
      );
    return rows.map(toWinnerView);
  }

  async listWinnerViewsByCampaign(
    shopId: string,
    campaignId: string,
  ): Promise<LuckyDrawWinnerView[]> {
    const rows = await winnerJoinQuery()
      .where(
        and(
          eq(schema.luckyDrawWinners.shopId, shopId),
          eq(schema.luckyDrawWinners.campaignId, campaignId),
        ),
      )
      .orderBy(
        asc(schema.luckyDrawWinners.createdAt),
        asc(schema.luckyDrawWinners.id),
      );
    return rows.map(toWinnerView);
  }

  async findWinnerById(
    shopId: string,
    id: string,
  ): Promise<LuckyDrawWinner | null> {
    const r = await db.query.luckyDrawWinners.findFirst({
      where: and(
        eq(schema.luckyDrawWinners.shopId, shopId),
        eq(schema.luckyDrawWinners.id, id),
      ),
    });
    return r ? toWinner(r) : null;
  }

  async findWinnerViewByClaimCode(
    shopId: string,
    claimCode: string,
  ): Promise<LuckyDrawWinnerView | null> {
    const rows = await winnerJoinQuery()
      .where(
        and(
          eq(schema.luckyDrawWinners.shopId, shopId),
          eq(schema.luckyDrawWinners.claimCode, claimCode),
        ),
      )
      .limit(1);
    return rows[0] ? toWinnerView(rows[0]) : null;
  }

  async updateWinner(
    shopId: string,
    id: string,
    input: UpdateLuckyDrawWinnerInput,
  ): Promise<LuckyDrawWinner | null> {
    const [r] = await db
      .update(schema.luckyDrawWinners)
      .set({
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notifiedAt !== undefined
          ? { notifiedAt: input.notifiedAt }
          : {}),
        ...(input.notifiedBy !== undefined
          ? { notifiedBy: input.notifiedBy }
          : {}),
        ...(input.claimedAt !== undefined
          ? { claimedAt: input.claimedAt }
          : {}),
        ...(input.claimedBy !== undefined
          ? { claimedBy: input.claimedBy }
          : {}),
        ...(input.claimNote !== undefined
          ? { claimNote: input.claimNote }
          : {}),
      })
      .where(
        and(
          eq(schema.luckyDrawWinners.shopId, shopId),
          eq(schema.luckyDrawWinners.id, id),
        ),
      )
      .returning();
    return r ? toWinner(r) : null;
  }

  async listWinnerViewsForCustomer(
    shopId: string,
    opts: { customerId: string; phone: string },
  ): Promise<LuckyDrawWinnerView[]> {
    const phone = opts.phone.trim();
    const match =
      phone.length > 0
        ? or(
            eq(schema.luckyDrawWinners.customerId, opts.customerId),
            eq(schema.luckyDrawWinners.customerPhoneSnapshot, phone),
          )
        : eq(schema.luckyDrawWinners.customerId, opts.customerId);
    const rows = await winnerJoinQuery()
      .where(
        and(eq(schema.luckyDrawWinners.shopId, shopId), match),
      )
      .orderBy(
        desc(schema.luckyDrawWinners.createdAt),
        desc(schema.luckyDrawWinners.id),
      );
    return rows.map(toWinnerView);
  }

  async listPublicWinnerViews(
    shopId: string,
    limit = 50,
  ): Promise<LuckyDrawWinnerView[]> {
    const rows = await winnerJoinQuery()
      .where(
        and(
          eq(schema.luckyDrawWinners.shopId, shopId),
          eq(schema.luckyDrawCampaigns.announcePublicly, true),
          eq(schema.luckyDrawDraws.status, "drawn"),
          sql`${schema.luckyDrawWinners.status} <> 'forfeited'`,
        ),
      )
      .orderBy(
        desc(schema.luckyDrawDraws.drawnAt),
        asc(schema.luckyDrawWinners.createdAt),
      )
      .limit(Math.max(1, Math.min(200, limit)));
    return rows.map(toWinnerView);
  }

  async forfeitExpiredWinners(nowIso: string): Promise<number> {
    const rows = await db
      .update(schema.luckyDrawWinners)
      .set({ status: "forfeited" })
      .where(
        and(
          isNotNull(schema.luckyDrawWinners.claimDeadlineAt),
          lt(schema.luckyDrawWinners.claimDeadlineAt, nowIso),
          inArray(schema.luckyDrawWinners.status, [
            "pending_notify",
            "notified",
          ]),
        ),
      )
      .returning({ id: schema.luckyDrawWinners.id });
    return rows.length;
  }
}
