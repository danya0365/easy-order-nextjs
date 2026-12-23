"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import { requireShopWrite } from "@/src/infrastructure/auth/session";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { bahtToSatang } from "@/src/presentation/lib/money";
import { bangkokLocalToIso } from "@/src/presentation/lib/bangkok-time";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { UpdateLuckyDrawModuleSettingsUseCase } from "@/src/application/use-cases/lucky-draw/UpdateLuckyDrawModuleSettingsUseCase";
import { CreateLuckyDrawCampaignUseCase } from "@/src/application/use-cases/lucky-draw/CreateLuckyDrawCampaignUseCase";
import { UpdateLuckyDrawCampaignUseCase } from "@/src/application/use-cases/lucky-draw/UpdateLuckyDrawCampaignUseCase";
import {
  SetLuckyDrawCampaignStatusUseCase,
  type LuckyDrawStatusAction,
} from "@/src/application/use-cases/lucky-draw/SetLuckyDrawCampaignStatusUseCase";
import { PreviewLuckyDrawBudgetUseCase } from "@/src/application/use-cases/lucky-draw/PreviewLuckyDrawBudgetUseCase";
import { PreviewLuckyDrawEntriesUseCase } from "@/src/application/use-cases/lucky-draw/PreviewLuckyDrawEntriesUseCase";
import { ExecuteLuckyDrawUseCase } from "@/src/application/use-cases/lucky-draw/ExecuteLuckyDrawUseCase";
import { VoidLuckyDrawUseCase } from "@/src/application/use-cases/lucky-draw/VoidLuckyDrawUseCase";
import { MarkWinnerNotifiedUseCase } from "@/src/application/use-cases/lucky-draw/MarkWinnerNotifiedUseCase";
import { ClaimWinnerUseCase } from "@/src/application/use-cases/lucky-draw/ClaimWinnerUseCase";
import { LuckyDrawServiceError } from "@/src/application/use-cases/lucky-draw/lucky-draw-errors";
import type {
  LuckyDrawCampaignFormInput,
  LuckyDrawPreviewInput,
  LuckyDrawPreviewResult,
  LuckyDrawPrizeFormRow,
} from "@/src/presentation/lib/lucky-draw-form-types";

export interface LuckyDrawActionState {
  error?: string;
  success?: string;
  campaignId?: string;
  drawId?: string;
  winnerId?: string;
}

async function errorText(e: unknown): Promise<string> {
  if (e instanceof LuckyDrawServiceError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return (await getTranslations("luckyDraw"))("errors.generic");
}

function toIsoOrThrow(local: string, label: string): string {
  const iso = bangkokLocalToIso(local ?? "");
  if (!iso) throw new LuckyDrawServiceError("invalid_input", `${label}ไม่ถูกต้อง`);
  return iso;
}

function cleanLocal(raw: string): string {
  // Accept `YYYY-MM-DDTHH:mm[:ss]` from datetime-local inputs.
  return raw.trim().slice(0, 16);
}

function budgetPayload(input: LuckyDrawPreviewInput) {
  const estimated: Record<string, number> = {};
  if (
    typeof input.estimatedCostPrintPercent === "number" &&
    Number.isFinite(input.estimatedCostPrintPercent)
  ) {
    estimated.print = input.estimatedCostPrintPercent;
  }
  if (
    typeof input.estimatedCostRentalPercent === "number" &&
    Number.isFinite(input.estimatedCostRentalPercent)
  ) {
    estimated.rental = input.estimatedCostRentalPercent;
  }
  return {
    mode: input.budgetMode,
    modules: input.budgetModules,
    ratioPercent: Number(input.ratioPercent),
    minSatang: bahtToSatang(Number(input.minBaht) || 0),
    maxSatang: bahtToSatang(Number(input.maxBaht) || 0),
    estimatedCostPercents: Object.keys(estimated).length ? estimated : undefined,
    overrideReason: input.overrideReason?.trim() || null,
  };
}

function eligibilityPayload(input: LuckyDrawPreviewInput) {
  return {
    modules: input.modules,
    ticketBasis: input.ticketBasis,
    stepSatang: bahtToSatang(Number(input.stepBaht) || 0),
    maxTicketsPerCustomer: Number(input.maxTicketsPerCustomer),
  };
}

function prizePayload(rows: LuckyDrawPrizeFormRow[]) {
  return (rows ?? []).map((r, i) => ({
    rank: i + 1,
    name: r.name,
    description: r.description ?? null,
    quantity: Number(r.quantity),
    valueSatang: bahtToSatang(Number(r.valueBaht) || 0),
    sortOrder: i,
  }));
}

async function revalidateLuckyDraw(shopId: string, campaignId?: string) {
  revalidatePath("/shop/lucky-draw");
  if (campaignId) revalidatePath(`/shop/lucky-draw/${campaignId}`);
  revalidatePath("/shop/lucky-draw/new");
  revalidatePath("/shop/settings");
  const shop = await container.shopRepository.findById(shopId);
  if (shop) {
    revalidatePath(`/s/${shop.slug}`);
    revalidatePath(`/s/${shop.slug}/winners`);
    revalidatePath(`/s/${shop.slug}/loyalty`);
  }
}

async function guardWrite(
  shopId: string,
  actorId: string,
  action: string,
  limit = 120,
): Promise<string | null> {
  const ip = await getClientIp();
  const guard = await container.sensitiveActionGuard.check({
    key: `lucky_draw:${action}:${shopId}:${actorId}`,
    limit,
    windowMs: 10 * 60_000,
    shopId,
    actorUserId: actorId,
    ip,
    alertTitle: "⚠️ ทำรายการลุ้นโชคถี่ผิดปกติ",
    alertBody: "มีการทำรายการโมดูลลุ้นโชคหลายครั้งในเวลาสั้น ๆ",
  });
  if (!guard.allowed) {
    const t = await getTranslations("luckyDraw");
    return t("errors.rate_limited");
  }
  return null;
}

/** Shop settings: toggle the lucky draw rewards module. */
export async function updateLuckyDrawModuleAction(
  _prev: LuckyDrawActionState,
  formData: FormData,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "module");
    if (limited) return { error: limited };
    const shop = await new UpdateLuckyDrawModuleSettingsUseCase(
      container.shopRepository,
    ).execute(shopId, {
      luckyDrawEnabled: formData.get("luckyDrawEnabled") === "on",
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawModuleUpdated,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { luckyDrawEnabled: shop.luckyDrawEnabled },
    });
    revalidatePath("/shop/settings");
    await revalidateLuckyDraw(shopId);
    return { success: "saved" };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Preview budget recommendation + eligible entries (no persistence). */
export async function previewLuckyDrawAction(
  input: LuckyDrawPreviewInput,
): Promise<{ error?: string; preview?: LuckyDrawPreviewResult }> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `lucky_draw_preview:${shopId}:${actor.id}:${ip}`,
      180,
      10 * 60_000,
    );
    if (!rl.allowed) {
      const t = await getTranslations("luckyDraw");
      return { error: t("errors.rate_limited") };
    }
    const startsAt = toIsoOrThrow(cleanLocal(input.startsAtLocal), "วันเริ่ม");
    const endsAt = toIsoOrThrow(cleanLocal(input.endsAtLocal), "วันสิ้นสุด");
    const budgetConfig = budgetPayload(input);
    const eligibilityConfig = eligibilityPayload(input);
    const prizes = prizePayload(input.prizes ?? []);
    const now = new Date();
    const [budgetOut, entriesOut] = await Promise.all([
      new PreviewLuckyDrawBudgetUseCase(
        container.orderRepository,
        container.orderPaymentRepository,
        container.productRepository,
        container.menuItemRepository,
      ).execute({
        shopId,
        budgetConfig,
        startsAt,
        endsAt,
        prizes,
        now,
      }),
      new PreviewLuckyDrawEntriesUseCase(
        container.orderRepository,
        container.orderPaymentRepository,
        container.productRepository,
        container.menuItemRepository,
      ).execute({
        shopId,
        eligibilityConfig,
        startsAt,
        endsAt,
        now,
      }),
    ]);
    const pool = entriesOut.pool;
    return {
      preview: {
        periodStart: budgetOut.periodStart,
        periodEnd: budgetOut.periodEnd,
        budget: {
          mode: budgetOut.budget.mode,
          recommendedBudgetSatang: budgetOut.budget.recommendedBudgetSatang,
          prizeTotalSatang: budgetOut.budget.prizeTotalSatang,
          overBudget: budgetOut.budget.overBudget,
          minSatang: budgetOut.budget.minSatang,
          maxSatang: budgetOut.budget.maxSatang,
          ratioPercent: budgetOut.budget.ratioPercent,
          missingCostQuantity: budgetOut.budget.missingCostQuantity,
          moduleRows: budgetOut.budget.moduleRows.map((r) => ({
            module: r.module,
            profitSatang: r.profitSatang,
            ratioPercent: r.ratioPercent,
            rawBudgetSatang: r.rawBudgetSatang,
            budgetSatang: r.budgetSatang,
          })),
        },
        moduleProfits: budgetOut.moduleProfits.map((p) => ({
          module: p.module,
          revenueSatang: p.revenueSatang,
          refundsSatang: p.refundsSatang,
          netRevenueSatang: p.netRevenueSatang,
          cogsSatang: p.cogsSatang,
          profitSatang: p.profitSatang,
          cogsEstimated: p.cogsEstimated,
          missingCostQuantity: p.missingCostQuantity,
        })),
        pool: {
          eligibleOrderCount: pool.eligibleOrderCount,
          anonymousEligibleOrders: pool.anonymousEligibleOrders,
          refundedExcludedOrders: pool.refundedExcludedOrders,
          totalTickets: pool.totalTickets,
          customerCount: pool.customerCount,
          sample: pool.entries.slice(0, 50).map((e) => ({
            orderId: e.orderId,
            customerName: e.customerName,
            customerPhone: e.customerPhone,
            lineKind: e.lineKind,
            spendSatang: e.spendSatang,
            tickets: e.tickets,
          })),
        },
      },
    };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Create a draft campaign with its prizes. */
export async function createLuckyDrawCampaignAction(
  input: LuckyDrawCampaignFormInput,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "create", 60);
    if (limited) return { error: limited };
    const startsAt = toIsoOrThrow(cleanLocal(input.startsAtLocal), "วันเริ่ม");
    const endsAt = toIsoOrThrow(cleanLocal(input.endsAtLocal), "วันสิ้นสุด");
    const budgetConfig = budgetPayload(input);
    const eligibilityConfig = eligibilityPayload(input);
    const { campaign, prizes } = await new CreateLuckyDrawCampaignUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
    ).execute({
      shopId,
      title: input.title,
      description: input.description ?? null,
      scheduleType: input.scheduleType,
      scheduleConfig:
        input.scheduleType === "monthly"
          ? {
              dayOfMonth: input.scheduleDayOfMonth,
              time: input.scheduleTime,
            }
          : {},
      startsAt,
      endsAt,
      eligibilityConfig,
      budgetConfig,
      claimDeadlineDays: input.claimDeadlineDays,
      announcePublicly: input.announcePublicly,
      prizes: prizePayload(input.prizes ?? []),
      createdBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawCampaignCreated,
      targetType: "lucky_draw_campaign",
      targetId: campaign.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        title: campaign.title,
        scheduleType: campaign.scheduleType,
        startsAt: campaign.startsAt,
        endsAt: campaign.endsAt,
        modules: campaign.budgetConfig.modules,
        budgetMode: campaign.budgetConfig.mode,
        prizeCount: prizes.length,
        prizeTotalSatang: prizes.reduce(
          (s, p) => s + p.valueSatang * p.quantity,
          0,
        ),
      },
    });
    await revalidateLuckyDraw(shopId, campaign.id);
    return { success: "created", campaignId: campaign.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Edit a campaign (locked after activation — title/description only). */
export async function updateLuckyDrawCampaignAction(
  input: Partial<LuckyDrawCampaignFormInput> & { campaignId: string },
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "update", 90);
    if (limited) return { error: limited };
    const usesRules =
      input.scheduleType !== undefined ||
      input.scheduleDayOfMonth !== undefined ||
      input.scheduleTime !== undefined ||
      input.startsAtLocal !== undefined ||
      input.endsAtLocal !== undefined ||
      input.modules !== undefined ||
      input.ticketBasis !== undefined ||
      input.stepBaht !== undefined ||
      input.maxTicketsPerCustomer !== undefined ||
      input.budgetMode !== undefined ||
      input.budgetModules !== undefined ||
      input.ratioPercent !== undefined ||
      input.minBaht !== undefined ||
      input.maxBaht !== undefined ||
      input.estimatedCostPrintPercent !== undefined ||
      input.estimatedCostRentalPercent !== undefined ||
      input.overrideReason !== undefined ||
      input.prizes !== undefined ||
      input.claimDeadlineDays !== undefined ||
      input.announcePublicly !== undefined;

    const payload: Parameters<
      UpdateLuckyDrawCampaignUseCase["execute"]
    >[0] = {
      shopId,
      campaignId: input.campaignId,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
    };
    if (usesRules) {
      if (input.scheduleType !== undefined) {
        payload.scheduleType = input.scheduleType;
      }
      if (input.scheduleType !== undefined || input.scheduleDayOfMonth !== undefined || input.scheduleTime !== undefined) {
        payload.scheduleConfig =
          input.scheduleType === "monthly"
            ? {
                dayOfMonth: input.scheduleDayOfMonth,
                time: input.scheduleTime,
              }
            : {};
      }
      if (input.startsAtLocal !== undefined) {
        payload.startsAt = toIsoOrThrow(
          cleanLocal(input.startsAtLocal),
          "วันเริ่ม",
        );
      }
      if (input.endsAtLocal !== undefined) {
        payload.endsAt = toIsoOrThrow(
          cleanLocal(input.endsAtLocal),
          "วันสิ้นสุด",
        );
      }
      if (
        input.modules !== undefined ||
        input.ticketBasis !== undefined ||
        input.stepBaht !== undefined ||
        input.maxTicketsPerCustomer !== undefined
      ) {
        const merged = {
          modules: input.modules ?? [],
          ticketBasis: input.ticketBasis ?? "per_order",
          stepBaht: input.stepBaht ?? 100,
          maxTicketsPerCustomer: input.maxTicketsPerCustomer ?? 20,
        } as LuckyDrawPreviewInput;
        payload.eligibilityConfig = eligibilityPayload(merged);
      }
      if (
        input.budgetMode !== undefined ||
        input.budgetModules !== undefined ||
        input.ratioPercent !== undefined ||
        input.minBaht !== undefined ||
        input.maxBaht !== undefined ||
        input.estimatedCostPrintPercent !== undefined ||
        input.estimatedCostRentalPercent !== undefined ||
        input.overrideReason !== undefined
      ) {
        const merged = {
          ...input,
          startsAtLocal: "",
          endsAtLocal: "",
          modules: [],
          ticketBasis: "per_order",
          stepBaht: 0,
          maxTicketsPerCustomer: 0,
          prizes: [],
        } as LuckyDrawPreviewInput;
        payload.budgetConfig = budgetPayload({
          startsAtLocal: merged.startsAtLocal,
          endsAtLocal: merged.endsAtLocal,
          modules: merged.modules,
          ticketBasis: merged.ticketBasis,
          stepBaht: merged.stepBaht,
          maxTicketsPerCustomer: merged.maxTicketsPerCustomer,
          budgetMode: input.budgetMode ?? "combined",
          budgetModules: input.budgetModules ?? [],
          ratioPercent: input.ratioPercent ?? 5,
          minBaht: input.minBaht ?? 0,
          maxBaht: input.maxBaht ?? 0,
          estimatedCostPrintPercent: input.estimatedCostPrintPercent,
          estimatedCostRentalPercent: input.estimatedCostRentalPercent,
          overrideReason: input.overrideReason,
          prizes: [],
        });
      }
      if (input.prizes !== undefined) payload.prizes = prizePayload(input.prizes);
      if (input.claimDeadlineDays !== undefined) {
        payload.claimDeadlineDays = input.claimDeadlineDays;
      }
      if (input.announcePublicly !== undefined) {
        payload.announcePublicly = input.announcePublicly;
      }
    }
    const { campaign } = await new UpdateLuckyDrawCampaignUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
    ).execute(payload);
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawCampaignUpdated,
      targetType: "lucky_draw_campaign",
      targetId: campaign.id,
      shopId,
      ip: await getClientIp(),
      metadata: { title: campaign.title, locked: campaign.rulesLockedAt !== null },
    });
    await revalidateLuckyDraw(shopId, campaign.id);
    return { success: "saved", campaignId: campaign.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Activate/pause/resume/end/archive a campaign. */
export async function setLuckyDrawCampaignStatusAction(
  campaignId: string,
  action: LuckyDrawStatusAction,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "status", 120);
    if (limited) return { error: limited };
    const campaign = await new SetLuckyDrawCampaignStatusUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
      container.orderRepository,
      container.orderPaymentRepository,
      container.productRepository,
      container.menuItemRepository,
    ).execute({ shopId, campaignId, action });
    const auditByAction: Record<LuckyDrawStatusAction, string> = {
      activate: AUDIT_ACTIONS.luckyDrawCampaignActivated,
      pause: AUDIT_ACTIONS.luckyDrawCampaignPaused,
      resume: AUDIT_ACTIONS.luckyDrawCampaignResumed,
      end: AUDIT_ACTIONS.luckyDrawCampaignEnded,
      archive: AUDIT_ACTIONS.luckyDrawCampaignArchived,
    };
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: auditByAction[action],
      targetType: "lucky_draw_campaign",
      targetId: campaign.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        status: campaign.status,
        rulesLockedAt: campaign.rulesLockedAt,
        overrideReason: campaign.budgetConfig.overrideReason ?? null,
      },
    });
    await revalidateLuckyDraw(shopId, campaign.id);
    return { success: "saved", campaignId: campaign.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Execute a manual draw now (server-side crypto RNG, atomic snapshot). */
export async function executeLuckyDrawAction(
  campaignId: string,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "draw", 30);
    if (limited) return { error: limited };
    const result = await new ExecuteLuckyDrawUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
      container.orderRepository,
      container.orderPaymentRepository,
      container.productRepository,
      container.menuItemRepository,
      container.notificationService,
    ).execute({
      shopId,
      campaignId,
      trigger: "manual",
      actorId: actor.id,
      now: new Date(),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawDrawExecuted,
      targetType: "lucky_draw_draw",
      targetId: result.draw.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        campaignId,
        status: result.draw.status,
        trigger: result.draw.trigger,
        candidateCount: result.draw.candidateCount,
        eligibleOrderCount: result.draw.eligibleOrderCount,
        anonymousEligibleOrders: result.draw.anonymousEligibleOrders,
        totalTickets: result.draw.totalTickets,
        winnerCount: result.winners.length,
        overBudget: result.draw.budgetSnapshot?.overBudget ?? null,
        recommendedBudgetSatang:
          result.draw.budgetSnapshot?.recommendedBudgetSatang ?? null,
        prizeTotalSatang: result.draw.budgetSnapshot?.prizeTotalSatang ?? null,
        overrideReason:
          result.draw.budgetSnapshot?.overrideReason ?? null,
      },
    });
    await revalidateLuckyDraw(shopId, campaignId);
    return {
      success:
        result.draw.status === "skipped_no_entries"
          ? "skipped_no_entries"
          : "drawn",
      drawId: result.draw.id,
    };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Void a drawn period (only when no winner has claimed) with audit reason. */
export async function voidLuckyDrawAction(
  drawId: string,
  reason: string,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "void", 30);
    if (limited) return { error: limited };
    const draw = await new VoidLuckyDrawUseCase(
      container.luckyDrawRepository,
    ).execute({
      shopId,
      drawId,
      reason,
      voidedBy: actor.id,
      now: new Date(),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawDrawVoided,
      targetType: "lucky_draw_draw",
      targetId: draw.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        campaignId: draw.campaignId,
        periodKey: draw.periodKey,
        reason: draw.voidReason,
      },
    });
    await revalidateLuckyDraw(shopId, draw.campaignId);
    return { success: "voided", drawId: draw.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Mark a winner as contacted (copy message / call / in person). */
export async function markWinnerNotifiedAction(
  winnerId: string,
): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "notify", 120);
    if (limited) return { error: limited };
    const winner = await new MarkWinnerNotifiedUseCase(
      container.luckyDrawRepository,
    ).execute({
      shopId,
      winnerId,
      actorId: actor.id,
      now: new Date(),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawWinnerNotified,
      targetType: "lucky_draw_winner",
      targetId: winner.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        campaignId: winner.campaignId,
        drawId: winner.drawId,
        status: winner.status,
      },
    });
    await revalidateLuckyDraw(shopId, winner.campaignId);
    return { success: "saved", winnerId: winner.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}

/** Mark a winner's prize as claimed (handover confirmed by staff). */
export async function claimWinnerAction(input: {
  winnerId?: string;
  claimCode?: string;
  claimNote?: string;
}): Promise<LuckyDrawActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const limited = await guardWrite(shopId, actor.id, "claim", 120);
    if (limited) return { error: limited };
    const winner = await new ClaimWinnerUseCase(
      container.luckyDrawRepository,
    ).execute({
      shopId,
      winnerId: input.winnerId,
      claimCode: input.claimCode,
      claimedBy: actor.id,
      claimNote: input.claimNote,
      now: new Date(),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.luckyDrawWinnerClaimed,
      targetType: "lucky_draw_winner",
      targetId: winner.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        campaignId: winner.campaignId,
        drawId: winner.drawId,
        status: winner.status,
        claimNote: winner.claimNote,
      },
    });
    await revalidateLuckyDraw(shopId, winner.campaignId);
    return { success: "claimed", winnerId: winner.id };
  } catch (e) {
    return { error: await errorText(e) };
  }
}
