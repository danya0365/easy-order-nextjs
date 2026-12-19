import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt } from "./_shared";
import { printJobs } from "./print-jobs";
import { shops } from "./shops";

/** Uploaded file attached to a print job. Private — served via auth-gated route. */
export const printFiles = sqliteTable(
  "print_files",
  {
    id: id(),
    jobId: text()
      .notNull()
      .references(() => printJobs.id, { onDelete: "cascade" }),
    /** Denormalized for fast shop-scoped authorization checks. */
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    storageKey: text().notNull(),
    fileName: text().notNull(),
    sizeBytes: integer().notNull().default(0),
    contentType: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("print_files_job_idx").on(t.jobId),
    index("print_files_shop_idx").on(t.shopId),
  ],
);
