import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";
import { users } from "./users";
import { rentalResources, rentalSessions } from "./rental";

export const RENTAL_BOOKING_STATUSES = [
  "booked",
  "seated",
  "cancelled",
  "no_show",
] as const;
export type RentalBookingStatus = (typeof RENTAL_BOOKING_STATUSES)[number];

/**
 * A customer's advance booking for a rental resource. Times are UTC instants
 * (`startsAt`..`endsAt`). A booking only blocks the slot while status is
 * `booked` or `seated`; `seated` means staff checked the customer in and
 * started a real rental session (`sessionId`).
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
