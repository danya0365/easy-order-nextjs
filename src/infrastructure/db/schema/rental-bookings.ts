import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";
import { users } from "./users";
import { rentalResources, rentalSessions } from "./rental";

export const RENTAL_BOOKING_STATUSES = [
  "pending",
  "booked",
  "seated",
  "cancelled",
  "rejected",
  "expired",
  "no_show",
] as const;
export type RentalBookingStatus = (typeof RENTAL_BOOKING_STATUSES)[number];

export const RENTAL_DEPOSIT_STATUSES = ["none", "unpaid", "paid"] as const;
export type RentalDepositStatus = (typeof RENTAL_DEPOSIT_STATUSES)[number];

export const RENTAL_DEPOSIT_PAYMENT_METHODS = ["promptpay_qr", "cash"] as const;
export type RentalDepositPaymentMethod =
  (typeof RENTAL_DEPOSIT_PAYMENT_METHODS)[number];

/** What happened to a paid deposit once the booking ended without service. */
export const RENTAL_DEPOSIT_RESOLUTIONS = ["refunded", "forfeited"] as const;
export type RentalDepositResolution =
  (typeof RENTAL_DEPOSIT_RESOLUTIONS)[number];

/**
 * A customer's advance booking for a rental resource. Times are UTC instants
 * (`startsAt`..`endsAt`). A booking blocks the slot while status is `pending`,
 * `booked` or `seated` (seated relies on the active session). Public bookings
 * can start as `pending` when the shop requires approval and/or a deposit;
 * they move to `booked` once both requirements are satisfied, or expire.
 */
export const rentalBookings = sqliteTable(
  "rental_bookings",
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
    customerName: text().notNull(),
    customerPhone: text().notNull(),
    startsAt: text().notNull(),
    endsAt: text().notNull(),
    durationMinutes: integer().notNull(),
    status: text({ enum: RENTAL_BOOKING_STATUSES })
      .notNull()
      .default("booked"),
    note: text(),
    /** Public booking workflow snapshot: shop approval needed. */
    approvalRequired: integer({ mode: "boolean" }).notNull().default(false),
    confirmedAt: text(),
    /** Required deposit in satang (0 = none). */
    depositSatang: integer().notNull().default(0),
    depositStatus: text({ enum: RENTAL_DEPOSIT_STATUSES })
      .notNull()
      .default("none"),
    depositPaidAt: text(),
    depositPaymentMethod: text({ enum: RENTAL_DEPOSIT_PAYMENT_METHODS }),
    /** Refund/forfeit decision once a paid deposit's booking is cancelled/rejected/no-show. */
    depositResolution: text({ enum: RENTAL_DEPOSIT_RESOLUTIONS }),
    depositResolvedAt: text(),
    /** Deadline for an unpaid deposit; cron expires the hold after this. */
    paymentDueAt: text(),
    /** How many times the booking was moved to a new time slot. */
    rescheduleCount: integer().notNull().default(0),
    sessionId: text().references(() => rentalSessions.id, {
      onDelete: "set null",
    }),
    createdBy: text().references(() => users.id, { onDelete: "set null" }),
    updatedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("rental_bookings_shop_starts_idx").on(t.shopId, t.startsAt),
    index("rental_bookings_shop_resource_starts_idx").on(
      t.shopId,
      t.resourceId,
      t.startsAt,
    ),
    index("rental_bookings_session_idx").on(t.sessionId),
  ],
);

export const RENTAL_WAITLIST_STATUSES = [
  "waiting",
  "notified",
  "converted",
  "cancelled",
  "expired",
] as const;
export type RentalWaitlistStatus = (typeof RENTAL_WAITLIST_STATUSES)[number];

/**
 * A customer's request to be contacted when a busy slot becomes available.
 * Waitlist entries never block the calendar; staff can mark them notified or
 * convert them into a real booking once the slot is free.
 */
export const rentalWaitlistEntries = sqliteTable(
  "rental_waitlist_entries",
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
    customerName: text().notNull(),
    customerPhone: text().notNull(),
    startsAt: text().notNull(),
    endsAt: text().notNull(),
    durationMinutes: integer().notNull(),
    status: text({ enum: RENTAL_WAITLIST_STATUSES })
      .notNull()
      .default("waiting"),
    note: text(),
    notifiedAt: text(),
    convertedBookingId: text().references(() => rentalBookings.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("rental_waitlist_shop_starts_idx").on(t.shopId, t.startsAt),
    index("rental_waitlist_shop_resource_starts_idx").on(
      t.shopId,
      t.resourceId,
      t.startsAt,
    ),
    index("rental_waitlist_shop_customer_idx").on(t.shopId, t.customerId),
  ],
);
