import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";
import { orders } from "./orders";

export const COLOR_MODES = ["color", "bw"] as const;
export const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
export const SIDED_OPTIONS = ["single", "double"] as const;
export const PRINT_JOB_STATUSES = [
  "received",
  "printing",
  "ready",
  "completed",
  "cancelled",
] as const;
export const PRINT_PAYMENT_STATUSES = ["unpaid", "paid"] as const;
export const PRINT_PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

/** A customer's document-printing request, processed by shop staff. */
export const printJobs = sqliteTable(
  "print_jobs",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    /** Bound member who placed the job (set-null on customer delete). */
    customerId: text().references(() => customers.id, { onDelete: "set null" }),
    /** Customer-facing tracking code (short, unambiguous alphabet). */
    code: text().notNull().unique(),
    /** Snapshot of the customer name/phone at placement time. */
    customerName: text().notNull(),
    customerPhone: text(),
    copies: integer().notNull().default(1),
    colorMode: text({ enum: COLOR_MODES }).notNull().default("bw"),
    paperSize: text({ enum: PAPER_SIZES }).notNull().default("A4"),
    sided: text({ enum: SIDED_OPTIONS }).notNull().default("single"),
    note: text(),
    status: text({ enum: PRINT_JOB_STATUSES }).notNull().default("received"),
    /** Page count per copy (estimated from files or entered by customer/staff). */
    pageCount: integer().notNull().default(0),
    /** Quoted price snapshot in satang (server-computed from pricing rules). */
    priceSatang: integer().notNull().default(0),
    paymentStatus: text({ enum: PRINT_PAYMENT_STATUSES })
      .notNull()
      .default("unpaid"),
    paymentMethod: text({ enum: PRINT_PAYMENT_METHODS }),
    /** Order created/linked when the job is paid (set-null on order delete). */
    orderId: text().references(() => orders.id, { onDelete: "set null" }),
    paidAt: text(),
    /** ISO instant the current quote was locked (creation / page-count adjust). */
    quoteLockedAt: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("print_jobs_shop_status_created_idx").on(
      t.shopId,
      t.status,
      t.createdAt,
    ),
    index("print_jobs_shop_customer_idx").on(
      t.shopId,
      t.customerId,
      t.createdAt,
    ),
    index("print_jobs_code_idx").on(t.code),
    index("print_jobs_order_idx").on(t.orderId),
  ],
);
