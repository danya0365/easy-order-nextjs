import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";
import { orders } from "./orders";
import { users } from "./users";

export const RENTAL_RESOURCE_KINDS = ["ps5", "other"] as const;
export type RentalResourceKind = (typeof RENTAL_RESOURCE_KINDS)[number];
export const RENTAL_SESSION_STATUSES = ["active", "ended", "cancelled"] as const;
export type RentalSessionStatus = (typeof RENTAL_SESSION_STATUSES)[number];

/**
 * A rentable machine (PS5 and similar) with its hourly billing rule. The rule
 * is copied onto each session at start so later price edits never rewrite an
 * in-flight or historical charge.
 */
export const rentalResources = sqliteTable(
  "rental_resources",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    name: text().notNull(),
    kind: text({ enum: RENTAL_RESOURCE_KINDS }).notNull().default("ps5"),
    /** Normal hourly rate in satang. */
    hourlyRateSatang: integer().notNull().default(0),
    /** Overtime hourly rate; null = same as the normal rate. */
    overtimeRateSatang: integer(),
    /** Billing block in minutes (round up). */
    billingUnitMinutes: integer().notNull().default(60),
    minimumMinutes: integer().notNull().default(60),
    graceMinutes: integer().notNull().default(0),
    isActive: integer({ mode: "boolean" }).notNull().default(true),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("rental_resources_shop_active_idx").on(t.shopId, t.isActive),
    index("rental_resources_shop_sort_idx").on(t.shopId, t.sortOrder),
  ],
);

/**
 * One rental session (timer) for a resource. Billing snapshots are written at
 * start; `endedAt`/`durationMinutes`/`chargeSatang` are written on stop, and
 * `orderId` is linked when the session is settled (paid).
 */
export const rentalSessions = sqliteTable(
  "rental_sessions",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    resourceId: text()
      .notNull()
      .references(() => rentalResources.id),
    customerId: text().references(() => customers.id, {
      onDelete: "set null",
    }),
    customerName: text(),
    customerPhone: text(),
    status: text({ enum: RENTAL_SESSION_STATUSES })
      .notNull()
      .default("active"),
    rateSnapshotSatang: integer().notNull().default(0),
    overtimeRateSnapshotSatang: integer(),
    billingUnitMinutesSnapshot: integer().notNull().default(60),
    minimumMinutesSnapshot: integer().notNull().default(60),
    graceMinutesSnapshot: integer().notNull().default(0),
    plannedEndAt: text(),
    startedAt: text().notNull(),
    endedAt: text(),
    durationMinutes: integer(),
    chargeSatang: integer(),
    note: text(),
    /** Order created/linked when the session is settled (set-null on delete). */
    orderId: text().references(() => orders.id, { onDelete: "set null" }),
    performedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("rental_sessions_shop_status_idx").on(t.shopId, t.status),
    index("rental_sessions_shop_resource_idx").on(t.shopId, t.resourceId),
    index("rental_sessions_shop_customer_idx").on(t.shopId, t.customerId),
    index("rental_sessions_order_idx").on(t.orderId),
    // A resource can only have ONE active session at a time. The partial unique
    // index is the DB-level guarantee against a double-start race.
    uniqueIndex("rental_sessions_active_resource_unique")
      .on(t.resourceId)
      .where(sql`${t.status} = 'active'`),
  ],
);
