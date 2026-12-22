import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { id, createdAt, updatedAt } from "./_shared";
import { shops } from "./shops";
import { users } from "./users";

export const POS_SHIFT_STATUSES = ["open", "closed"] as const;
export type PosShiftStatus = (typeof POS_SHIFT_STATUSES)[number];

/**
 * One cashier shift ("กะ"). A shop may have at most one open shift at a time
 * (enforced by a partial unique index). Expected cash / counted cash / variance
 * are snapshotted when the shift is closed.
 */
export const posShifts = sqliteTable(
  "pos_shifts",
  {
    id: id(),
    shopId: text()
      .notNull()
      .references(() => shops.id, { onDelete: "cascade" }),
    openedBy: text().references(() => users.id, { onDelete: "set null" }),
    openedAt: text().notNull(),
    openingFloatSatang: integer().notNull().default(0),
    closedBy: text().references(() => users.id, { onDelete: "set null" }),
    closedAt: text(),
    expectedCashSatang: integer(),
    countedCashSatang: integer(),
    varianceSatang: integer(),
    status: text({ enum: POS_SHIFT_STATUSES }).notNull().default("open"),
    note: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("pos_shifts_shop_opened_idx").on(t.shopId, t.openedAt),
    index("pos_shifts_shop_status_idx").on(t.shopId, t.status),
    uniqueIndex("pos_shifts_open_shop_unique")
      .on(t.shopId)
      .where(sql`${t.status} = 'open'`),
  ],
);
