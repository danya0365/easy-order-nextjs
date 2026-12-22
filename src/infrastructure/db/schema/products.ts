import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";

/**
 * A retail item the shop sells (drinks from the fridge, snacks, ...). Separate
 * from menu items because retail has SKU/barcode and stock, and is sold at the
 * counter without a kitchen queue.
 */
export const products = sqliteTable(
  "products",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    sku: text(),
    barcode: text(),
    name: text().notNull(),
    category: text().notNull().default(""),
    priceSatang: integer().notNull(),
    costSatang: integer(),
    unit: text().notNull().default("ชิ้น"),
    imageUrl: text(),
    isActive: integer({ mode: "boolean" }).notNull().default(true),
    trackStock: integer({ mode: "boolean" }).notNull().default(true),
    /** Denormalised current stock (kept in sync with inventory_movements). */
    stockQty: integer().notNull().default(0),
    lowStockThreshold: integer().notNull().default(0),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("products_shop_active_idx").on(t.shopId, t.isActive),
    index("products_shop_category_idx").on(t.shopId, t.category),
    uniqueIndex("products_shop_sku_unique").on(t.shopId, t.sku),
    uniqueIndex("products_shop_barcode_unique").on(t.shopId, t.barcode),
  ],
);
