import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id } from "./_shared";
import { shops } from "./shops";
import { orders } from "./orders";
import { menuItems } from "./menu-items";

export const ORDER_LINE_KINDS = ["menu", "product", "print", "rental"] as const;
export type OrderLineKind = (typeof ORDER_LINE_KINDS)[number];

/**
 * One line of an order. `nameSnapshot`/`unitPriceSatang` are captured at order
 * time so later menu edits never rewrite historical orders. `menuItemId` keeps a
 * (set-null) link for analytics; deleting a menu item doesn't void past orders.
 */
export const orderItems = sqliteTable(
  "order_items",
  {
    id: id(),
    orderId: text()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    menuItemId: text().references(() => menuItems.id, { onDelete: "set null" }),
    /** Line category — menu item, retail product, print job, rental session. */
    lineKind: text({ enum: ORDER_LINE_KINDS }).notNull().default("menu"),
    /** Id of the source row (product/print_job/rental_session); null for menu. */
    refId: text(),
    /** JSON snapshot of module-specific details (null = none). */
    metadataJson: text(),
    nameSnapshot: text().notNull(),
    unitPriceSatang: integer().notNull(),
    quantity: integer().notNull(),
    lineTotalSatang: integer().notNull(),
    /** Unit cost snapshot (satang) taken from the retail product at sale time. */
    unitCostSatang: integer(),
    /** Per-unit loyalty bonus captured from the menu item at order time. */
    bonusPointsSnapshot: integer().notNull().default(0),
    // JSON snapshot of chosen options: [{group, choice, priceDeltaSatang}] (null = none).
    optionsJson: text(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);
