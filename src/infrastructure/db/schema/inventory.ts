import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt } from "./_shared";
import { shops } from "./shops";
import { products } from "./products";
import { orders } from "./orders";
import { orderItems } from "./order-items";
import { users } from "./users";

export const INVENTORY_MOVEMENT_TYPES = [
  "purchase",
  "sale",
  "adjust",
  "waste",
  "return",
] as const;
export type InventoryMovementType =
  (typeof INVENTORY_MOVEMENT_TYPES)[number];

/** Append-only stock ledger — never delete rows; fix mistakes with an adjust. */
export const inventoryMovements = sqliteTable(
  "inventory_movements",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Snapshot so the history still reads right if the product is renamed. */
    productNameSnapshot: text().notNull(),
    type: text({ enum: INVENTORY_MOVEMENT_TYPES }).notNull(),
    /** Signed: + restock/return/adjust-up, − sale/waste/adjust-down. */
    qtyDelta: integer().notNull(),
    balanceAfter: integer().notNull(),
    unitCostSatang: integer(),
    orderId: text().references(() => orders.id, { onDelete: "set null" }),
    orderItemId: text().references(() => orderItems.id, {
      onDelete: "set null",
    }),
    note: text(),
    performedBy: text().references(() => users.id, { onDelete: "set null" }),
    idempotencyKey: text().notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("inventory_movements_shop_created_idx").on(t.shopId, t.createdAt),
    index("inventory_movements_product_created_idx").on(
      t.productId,
      t.createdAt,
    ),
    index("inventory_movements_order_idx").on(t.orderId),
  ],
);
