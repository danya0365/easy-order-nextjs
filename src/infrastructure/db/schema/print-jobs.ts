import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { customers } from "./customers";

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
  ],
);
