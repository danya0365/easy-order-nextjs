import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { updatedAt } from "./_shared";
import { shops } from "./shops";

/**
 * Per-shop document-printing rates (1 row per shop). Missing row = defaults
 * from `domain/services/print-pricing.ts`.
 */
export const printPricingRules = sqliteTable("print_pricing_rules", {
  shopId: text()
    .primaryKey()
    .references(() => shops.id, { onDelete: "cascade" }),
  bwPriceSatangPerPage: integer().notNull().default(100),
  colorPriceSatangPerPage: integer().notNull().default(500),
  a3SurchargeSatang: integer().notNull().default(0),
  a5SurchargeSatang: integer().notNull().default(0),
  letterSurchargeSatang: integer().notNull().default(0),
  doubleSidedDiscountPercent: integer().notNull().default(0),
  minimumChargeSatang: integer().notNull().default(0),
  updatedAt: updatedAt(),
});
