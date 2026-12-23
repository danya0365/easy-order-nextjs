import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { users } from "./users";
import { customers } from "./customers";

export const LUCKY_DRAW_CAMPAIGN_STATUSES = [
  "draft",
  "active",
  "paused",
  "ended",
  "archived",
] as const;
export const LUCKY_DRAW_SCHEDULE_TYPES = ["manual", "monthly"] as const;
export const LUCKY_DRAW_DRAW_STATUSES = [
  "scheduled",
  "drawn",
  "voided",
  "skipped_no_entries",
] as const;
export const LUCKY_DRAW_WINNER_STATUSES = [
  "pending_notify",
  "notified",
  "claimed",
  "forfeited",
] as const;

export const luckyDrawCampaigns = sqliteTable(
  "lucky_draw_campaigns",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    title: text().notNull(),
    description: text(),
    status: text({ enum: LUCKY_DRAW_CAMPAIGN_STATUSES })
      .notNull()
      .default("draft"),
    scheduleType: text({ enum: LUCKY_DRAW_SCHEDULE_TYPES })
      .notNull()
      .default("manual"),
    /** JSON: LuckyDrawScheduleConfig */
    scheduleConfig: text().notNull().default("{}"),
    startsAt: text().notNull(),
    endsAt: text().notNull(),
    /** JSON: LuckyDrawEligibilityConfig */
    eligibilityConfig: text().notNull().default("{}"),
    /** JSON: LuckyDrawBudgetConfig */
    budgetConfig: text().notNull().default("{}"),
    claimDeadlineDays: integer().notNull().default(14),
    announcePublicly: integer({ mode: "boolean" }).notNull().default(true),
    rulesLockedAt: text(),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("lucky_draw_campaigns_shop_idx").on(t.shopId, t.createdAt),
    index("lucky_draw_campaigns_shop_status_idx").on(t.shopId, t.status),
  ],
);

export const luckyDrawPrizes = sqliteTable(
  "lucky_draw_prizes",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    campaignId: text()
      .notNull()
      .references(() => luckyDrawCampaigns.id, { onDelete: "cascade" }),
    rank: integer().notNull().default(1),
    name: text().notNull(),
    description: text(),
    quantity: integer().notNull().default(1),
    valueSatang: integer().notNull().default(0),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("lucky_draw_prizes_campaign_idx").on(t.campaignId, t.sortOrder),
    index("lucky_draw_prizes_shop_idx").on(t.shopId),
  ],
);

export const luckyDrawDraws = sqliteTable(
  "lucky_draw_draws",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    campaignId: text()
      .notNull()
      .references(() => luckyDrawCampaigns.id, { onDelete: "cascade" }),
    periodKey: text().notNull(),
    periodStart: text().notNull(),
    periodEnd: text().notNull(),
    scheduledFor: text(),
    status: text({ enum: LUCKY_DRAW_DRAW_STATUSES })
      .notNull()
      .default("scheduled"),
    trigger: text({ enum: ["manual", "cron"] }).notNull(),
    drawnAt: text(),
    drawnBy: text().references(() => users.id, { onDelete: "set null" }),
    candidateCount: integer().notNull().default(0),
    eligibleOrderCount: integer().notNull().default(0),
    anonymousEligibleOrders: integer().notNull().default(0),
    totalTickets: integer().notNull().default(0),
    /** JSON: LuckyDrawBudgetSnapshot */
    budgetSnapshot: text(),
    /** JSON: LuckyDrawProfitSnapshot */
    profitSnapshot: text(),
    /** JSON: LuckyDrawRngMetadata */
    rngMetadata: text(),
    voidedAt: text(),
    voidedBy: text().references(() => users.id, { onDelete: "set null" }),
    voidReason: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("lucky_draw_draws_campaign_period_unique").on(
      t.campaignId,
      t.periodKey,
    ),
    index("lucky_draw_draws_shop_campaign_idx").on(t.shopId, t.campaignId),
    index("lucky_draw_draws_shop_status_idx").on(t.shopId, t.status),
  ],
);

export const luckyDrawDrawCandidates = sqliteTable(
  "lucky_draw_draw_candidates",
  {
    id: id(),
    drawId: text()
      .notNull()
      .references(() => luckyDrawDraws.id, { onDelete: "cascade" }),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    customerId: text().references(() => customers.id, { onDelete: "set null" }),
    orderId: text().notNull(),
    lineKind: text().notNull(),
    spendSatang: integer().notNull().default(0),
    ticketCount: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("lucky_draw_candidates_draw_idx").on(t.drawId),
    index("lucky_draw_candidates_shop_idx").on(t.shopId),
  ],
);

export const luckyDrawWinners = sqliteTable(
  "lucky_draw_winners",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    drawId: text()
      .notNull()
      .references(() => luckyDrawDraws.id, { onDelete: "cascade" }),
    campaignId: text()
      .notNull()
      .references(() => luckyDrawCampaigns.id, { onDelete: "cascade" }),
    prizeId: text()
      .notNull()
      .references(() => luckyDrawPrizes.id, { onDelete: "cascade" }),
    customerId: text().references(() => customers.id, { onDelete: "set null" }),
    customerNameSnapshot: text(),
    customerPhoneSnapshot: text(),
    ticketCount: integer().notNull().default(1),
    claimCode: text().notNull().unique(),
    status: text({ enum: LUCKY_DRAW_WINNER_STATUSES })
      .notNull()
      .default("pending_notify"),
    notifiedAt: text(),
    notifiedBy: text().references(() => users.id, { onDelete: "set null" }),
    claimDeadlineAt: text(),
    claimedAt: text(),
    claimedBy: text().references(() => users.id, { onDelete: "set null" }),
    claimNote: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("lucky_draw_winners_draw_idx").on(t.drawId),
    index("lucky_draw_winners_campaign_idx").on(t.campaignId),
    index("lucky_draw_winners_shop_idx").on(t.shopId, t.createdAt),
    index("lucky_draw_winners_customer_idx").on(t.shopId, t.customerId),
    index("lucky_draw_winners_phone_idx").on(t.shopId, t.customerPhoneSnapshot),
  ],
);
