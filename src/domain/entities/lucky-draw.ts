/**
 * Lucky Draw ("ลุ้นโชคลูกค้า") — Tier 3 vertical.
 *
 * Campaigns are seeded from real shop profit (per module or combined), draw
 * physical prizes by ticket weight without replacement, and let walk-in /
 * member customers claim prizes with a claim code. All money is integer satang.
 */

export const LUCKY_DRAW_MODULES = ["menu", "product", "print", "rental"] as const;
export type LuckyDrawModule = (typeof LUCKY_DRAW_MODULES)[number];

export const LUCKY_DRAW_STATUSES = [
  "draft",
  "active",
  "paused",
  "ended",
  "archived",
] as const;
export type LuckyDrawCampaignStatus = (typeof LUCKY_DRAW_STATUSES)[number];

export const LUCKY_DRAW_SCHEDULE_TYPES = ["manual", "monthly"] as const;
export type LuckyDrawScheduleType = (typeof LUCKY_DRAW_SCHEDULE_TYPES)[number];

export const LUCKY_DRAW_BUDGET_MODES = ["combined", "per_module"] as const;
export type LuckyDrawBudgetMode = (typeof LUCKY_DRAW_BUDGET_MODES)[number];

export const LUCKY_DRAW_TICKET_BASES = ["per_order", "per_spend"] as const;
export type LuckyDrawTicketBasis = (typeof LUCKY_DRAW_TICKET_BASES)[number];

export interface LuckyDrawScheduleConfig {
  /** Monthly draw: day of month (1–31, clamped to month length). */
  dayOfMonth?: number;
  /** Monthly draw: "HH:MM" Asia/Bangkok. */
  time?: string;
}

export interface LuckyDrawEligibilityConfig {
  modules: LuckyDrawModule[];
  ticketBasis: LuckyDrawTicketBasis;
  /** Spend per ticket for `per_spend` (satang). */
  stepSatang: number;
  /** Max tickets one customer can hold per period (0 = unlimited). */
  maxTicketsPerCustomer: number;
}

export interface LuckyDrawBudgetConfig {
  mode: LuckyDrawBudgetMode;
  modules: LuckyDrawModule[];
  /** Default % of profit allocated to prizes. */
  ratioPercent: number;
  /** Optional per-module ratio overrides (% of that module's profit). */
  moduleRatios?: Partial<Record<LuckyDrawModule, number>>;
  /** Estimated cost % for modules without COGS data (print/rental). */
  estimatedCostPercents?: Partial<Record<LuckyDrawModule, number>>;
  minSatang: number;
  maxSatang: number;
  overrideReason?: string | null;
}

export interface LuckyDrawCampaign {
  id: string;
  shopId: string;
  title: string;
  description: string | null;
  status: LuckyDrawCampaignStatus;
  scheduleType: LuckyDrawScheduleType;
  scheduleConfig: LuckyDrawScheduleConfig;
  startsAt: string;
  endsAt: string;
  eligibilityConfig: LuckyDrawEligibilityConfig;
  budgetConfig: LuckyDrawBudgetConfig;
  claimDeadlineDays: number;
  announcePublicly: boolean;
  rulesLockedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LuckyDrawPrize {
  id: string;
  shopId: string;
  campaignId: string;
  rank: number;
  name: string;
  description: string | null;
  quantity: number;
  valueSatang: number;
  sortOrder: number;
  createdAt: string;
}

export const LUCKY_DRAW_DRAW_STATUSES = [
  "scheduled",
  "drawn",
  "voided",
  "skipped_no_entries",
] as const;
export type LuckyDrawDrawStatus = (typeof LUCKY_DRAW_DRAW_STATUSES)[number];

export const LUCKY_DRAW_TRIGGERS = ["manual", "cron"] as const;
export type LuckyDrawTrigger = (typeof LUCKY_DRAW_TRIGGERS)[number];

export interface LuckyDrawBudgetSnapshotModule {
  module: LuckyDrawModule;
  revenueSatang: number;
  refundsSatang: number;
  cogsSatang: number;
  profitSatang: number;
}

export interface LuckyDrawBudgetSnapshot {
  mode: LuckyDrawBudgetMode;
  modules: LuckyDrawModule[];
  ratioPercent: number;
  minSatang: number;
  maxSatang: number;
  moduleRows: Array<{
    module: LuckyDrawModule;
    profitSatang: number;
    ratioPercent: number;
    rawBudgetSatang: number;
    budgetSatang: number;
  }>;
  recommendedBudgetSatang: number;
  prizeTotalSatang: number;
  overBudget: boolean;
  overrideReason: string | null;
  estimatedCostPercents: Partial<Record<LuckyDrawModule, number>>;
  missingCostQuantity: number;
}

export interface LuckyDrawProfitSnapshot {
  rows: LuckyDrawBudgetSnapshotModule[];
  totalRevenueSatang: number;
  totalRefundsSatang: number;
  totalCogsSatang: number;
  totalProfitSatang: number;
}

export interface LuckyDrawRngMetadata {
  algorithm: "crypto.randomInt";
  candidateCount: number;
  prizeUnitCount: number;
  drawOrder: Array<{
    customerKey: string;
    weightAtDraw: number;
    prizeId: string;
    prizeName: string;
  }>;
}

export interface LuckyDrawDraw {
  id: string;
  shopId: string;
  campaignId: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  scheduledFor: string | null;
  status: LuckyDrawDrawStatus;
  trigger: LuckyDrawTrigger;
  drawnAt: string | null;
  drawnBy: string | null;
  candidateCount: number;
  eligibleOrderCount: number;
  anonymousEligibleOrders: number;
  totalTickets: number;
  budgetSnapshot: LuckyDrawBudgetSnapshot | null;
  profitSnapshot: LuckyDrawProfitSnapshot | null;
  rngMetadata: LuckyDrawRngMetadata | null;
  voidedAt: string | null;
  voidedBy: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LuckyDrawDrawCandidate {
  id: string;
  drawId: string;
  shopId: string;
  customerId: string | null;
  orderId: string;
  lineKind: LuckyDrawModule;
  spendSatang: number;
  ticketCount: number;
  createdAt: string;
}

export const LUCKY_DRAW_WINNER_STATUSES = [
  "pending_notify",
  "notified",
  "claimed",
  "forfeited",
] as const;
export type LuckyDrawWinnerStatus = (typeof LUCKY_DRAW_WINNER_STATUSES)[number];

export interface LuckyDrawWinner {
  id: string;
  shopId: string;
  drawId: string;
  campaignId: string;
  prizeId: string;
  customerId: string | null;
  customerNameSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  ticketCount: number;
  claimCode: string;
  status: LuckyDrawWinnerStatus;
  notifiedAt: string | null;
  notifiedBy: string | null;
  claimDeadlineAt: string | null;
  claimedAt: string | null;
  claimedBy: string | null;
  claimNote: string | null;
  createdAt: string;
}

/** Winner row joined with campaign/prize info for shop + customer views. */
export interface LuckyDrawWinnerView extends LuckyDrawWinner {
  campaignTitle: string;
  prizeName: string;
  prizeValueSatang: number;
  drawPeriodKey: string;
  drawStatus: LuckyDrawDrawStatus;
  announcePublicly: boolean;
}

/** Public (masked) winner row for `/s/[slug]/winners`. */
export interface PublicLuckyDrawWinner {
  id: string;
  displayName: string;
  maskedPhone: string;
  prizeName: string;
  campaignTitle: string;
  drawnAt: string | null;
}

/** A campaign with quick aggregate counts for the owner's list page. */
export interface LuckyDrawCampaignSummary {
  campaign: LuckyDrawCampaign;
  prizeCount: number;
  prizeTotalSatang: number;
  drawCount: number;
  winnerCount: number;
}
