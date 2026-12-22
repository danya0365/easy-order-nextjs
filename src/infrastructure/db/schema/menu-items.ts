import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { menuCategories } from "./menu-categories";

/** A single orderable item on a shop's menu. Price is stored in satang. */
export const menuItems = sqliteTable(
  "menu_items",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    categoryId: text()
      .notNull()
      .references(() => menuCategories.id, { onDelete: "cascade" }),
    name: text().notNull(),
    description: text(),
    priceSatang: integer().notNull(),
    /** Optional unit cost in satang (used for profit reports). */
    costSatang: integer(),
    imageUrl: text(),
    isAvailable: integer({ mode: "boolean" }).notNull().default(true),
    isRecommended: integer({ mode: "boolean" }).notNull().default(false),
    /**
     * Optional per-unit points bonus for this item (e.g. clearing near-expiry
     * stock). Added on top of the shop's spend-based points at payment time.
     * The active value is snapshotted onto order_items when the order is placed.
     */
    bonusPointsEnabled: integer({ mode: "boolean" }).notNull().default(false),
    bonusPoints: integer().notNull().default(0),
    /** Optional promo window (ISO 8601); null start/end = open-ended. */
    bonusStartsAt: text(),
    bonusEndsAt: text(),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("menu_items_shop_idx").on(t.shopId),
    index("menu_items_category_idx").on(t.categoryId),
  ],
);
