import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { InventoryMovement } from "@/src/domain/entities";
import type {
  IInventoryRepository,
  ListInventoryMovementsOpts,
} from "@/src/application/repositories/IInventoryRepository";

type Row = typeof schema.inventoryMovements.$inferSelect;

function toMovement(r: Row): InventoryMovement {
  return {
    id: r.id,
    shopId: r.shopId,
    productId: r.productId,
    productNameSnapshot: r.productNameSnapshot,
    type: r.type,
    qtyDelta: r.qtyDelta,
    balanceAfter: r.balanceAfter,
    unitCostSatang: r.unitCostSatang ?? null,
    orderId: r.orderId ?? null,
    orderItemId: r.orderItemId ?? null,
    note: r.note ?? null,
    performedBy: r.performedBy ?? null,
    idempotencyKey: r.idempotencyKey,
    createdAt: r.createdAt,
  };
}

export class DrizzleInventoryRepository implements IInventoryRepository {
  async listByShop(
    shopId: string,
    opts: ListInventoryMovementsOpts = {},
  ): Promise<InventoryMovement[]> {
    const limit = Math.min(200, Math.max(1, opts.limit ?? 100));
    const rows = await db
      .select()
      .from(schema.inventoryMovements)
      .where(
        and(
          eq(schema.inventoryMovements.shopId, shopId),
          ...(opts.productId
            ? [eq(schema.inventoryMovements.productId, opts.productId)]
            : []),
        ),
      )
      .orderBy(
        desc(schema.inventoryMovements.createdAt),
        desc(schema.inventoryMovements.id),
      )
      .limit(limit);
    return rows.map(toMovement);
  }
}
