import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt } from "./_shared";
import { shops } from "./shops";
import { orders } from "./orders";
import { posShifts } from "./pos-shifts";
import { users } from "./users";

/** Tender methods recorded on the payment ledger (split payments allowed). */
export const ORDER_PAYMENT_TENDER_METHODS = [
  "cash",
  "promptpay_qr",
  "tab",
  "transfer",
] as const;
export type OrderPaymentTenderMethod =
  (typeof ORDER_PAYMENT_TENDER_METHODS)[number];

/**
 * Append-only payment rows for a bill. One order can have several rows (split
 * payment: e.g. cash 100 + QR 50). A wrong row is voided (never deleted).
 */
export const orderPayments = sqliteTable(
  "order_payments",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    method: text({ enum: ORDER_PAYMENT_TENDER_METHODS }).notNull(),
    amountSatang: integer().notNull(),
    shiftId: text().references(() => posShifts.id, { onDelete: "set null" }),
    /** Manual reference/slip number (optional). */
    reference: text(),
    performedBy: text().references(() => users.id, { onDelete: "set null" }),
    voidedAt: text(),
    voidedBy: text().references(() => users.id, { onDelete: "set null" }),
    voidReason: text(),
    /** Prevents double-submit of the same tender (unique across the system). */
    idempotencyKey: text().notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("order_payments_shop_created_idx").on(t.shopId, t.createdAt),
    index("order_payments_order_idx").on(t.orderId),
    index("order_payments_shift_idx").on(t.shiftId),
  ],
);

/** Append-only refund ledger for a bill (full or partial). */
export const orderRefunds = sqliteTable(
  "order_refunds",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    amountSatang: integer().notNull(),
    reason: text().notNull(),
    method: text({ enum: ORDER_PAYMENT_TENDER_METHODS }).notNull(),
    shiftId: text().references(() => posShifts.id, { onDelete: "set null" }),
    performedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("order_refunds_shop_created_idx").on(t.shopId, t.createdAt),
    index("order_refunds_order_idx").on(t.orderId),
    index("order_refunds_shift_idx").on(t.shiftId),
  ],
);
