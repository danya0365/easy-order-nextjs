import "server-only";

import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { InventoryMovement, Product } from "@/src/domain/entities";
import { stockAfter } from "@/src/domain/services/retail";
import type {
  AdjustStockInput,
  CreateProductInput,
  IProductRepository,
  UpdateProductInput,
} from "@/src/application/repositories/IProductRepository";

type Row = typeof schema.products.$inferSelect;
type MovementRow = typeof schema.inventoryMovements.$inferSelect;

function toProduct(r: Row): Product {
  return {
    id: r.id,
    shopId: r.shopId,
    sku: r.sku ?? null,
    barcode: r.barcode ?? null,
    name: r.name,
    category: r.category,
    priceSatang: r.priceSatang,
    costSatang: r.costSatang ?? null,
    unit: r.unit,
    imageUrl: r.imageUrl ?? null,
    isActive: r.isActive,
    trackStock: r.trackStock,
    stockQty: r.stockQty,
    lowStockThreshold: r.lowStockThreshold,
    sortOrder: r.sortOrder,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toMovement(r: MovementRow): InventoryMovement {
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

export class DrizzleProductRepository implements IProductRepository {
  async create(input: CreateProductInput): Promise<Product> {
    const [r] = await db
      .insert(schema.products)
      .values({
        shopId: input.shopId,
        sku: input.sku ?? null,
        barcode: input.barcode ?? null,
        name: input.name,
        category: input.category ?? "",
        priceSatang: input.priceSatang,
        costSatang: input.costSatang ?? null,
        unit: input.unit ?? "ชิ้น",
        imageUrl: input.imageUrl ?? null,
        trackStock: input.trackStock ?? true,
        stockQty: input.stockQty ?? 0,
        lowStockThreshold: input.lowStockThreshold ?? 0,
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();
    return toProduct(r);
  }

  async update(
    shopId: string,
    id: string,
    patch: UpdateProductInput,
  ): Promise<Product> {
    const [r] = await db
      .update(schema.products)
      .set({
        ...(patch.sku !== undefined ? { sku: patch.sku } : {}),
        ...(patch.barcode !== undefined ? { barcode: patch.barcode } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.priceSatang !== undefined
          ? { priceSatang: patch.priceSatang }
          : {}),
        ...(patch.costSatang !== undefined
          ? { costSatang: patch.costSatang }
          : {}),
        ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
        ...(patch.imageUrl !== undefined ? { imageUrl: patch.imageUrl } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.trackStock !== undefined
          ? { trackStock: patch.trackStock }
          : {}),
        ...(patch.lowStockThreshold !== undefined
          ? { lowStockThreshold: patch.lowStockThreshold }
          : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(schema.products.shopId, shopId), eq(schema.products.id, id)))
      .returning();
    if (!r) throw new Error("ไม่พบสินค้า");
    return toProduct(r);
  }

  async findById(shopId: string, id: string): Promise<Product | null> {
    const r = await db.query.products.findFirst({
      where: and(
        eq(schema.products.shopId, shopId),
        eq(schema.products.id, id),
      ),
    });
    return r ? toProduct(r) : null;
  }

  async findBySku(shopId: string, sku: string): Promise<Product | null> {
    const r = await db.query.products.findFirst({
      where: and(
        eq(schema.products.shopId, shopId),
        eq(schema.products.sku, sku),
      ),
    });
    return r ? toProduct(r) : null;
  }

  async findByBarcode(shopId: string, barcode: string): Promise<Product | null> {
    const r = await db.query.products.findFirst({
      where: and(
        eq(schema.products.shopId, shopId),
        eq(schema.products.barcode, barcode),
      ),
    });
    return r ? toProduct(r) : null;
  }

  async listByShop(shopId: string): Promise<Product[]> {
    const rows = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.shopId, shopId))
      .orderBy(
        asc(schema.products.sortOrder),
        asc(schema.products.name),
        asc(schema.products.id),
      );
    return rows.map(toProduct);
  }

  async listActiveByShop(shopId: string): Promise<Product[]> {
    const rows = await db
      .select()
      .from(schema.products)
      .where(
        and(
          eq(schema.products.shopId, shopId),
          eq(schema.products.isActive, true),
        ),
      )
      .orderBy(
        asc(schema.products.sortOrder),
        asc(schema.products.name),
        asc(schema.products.id),
      );
    return rows.map(toProduct);
  }

  async listByIds(shopId: string, ids: string[]): Promise<Product[]> {
    if (ids.length === 0) return [];
    const rows = await db
      .select()
      .from(schema.products)
      .where(
        and(
          eq(schema.products.shopId, shopId),
          inArray(schema.products.id, ids),
        ),
      );
    return rows.map(toProduct);
  }

  async listLowStock(shopId: string): Promise<Product[]> {
    const rows = await db
      .select()
      .from(schema.products)
      .where(
        and(
          eq(schema.products.shopId, shopId),
          eq(schema.products.isActive, true),
          eq(schema.products.trackStock, true),
          lte(schema.products.stockQty, schema.products.lowStockThreshold),
        ),
      )
      .orderBy(asc(schema.products.stockQty), asc(schema.products.name));
    return rows.map(toProduct);
  }

  async adjustStock(
    input: AdjustStockInput,
  ): Promise<{ product: Product; movement: InventoryMovement }> {
    const delta = Math.trunc(input.qtyDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error("จำนวนที่ปรับต้องไม่เป็นศูนย์");
    }

    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.products)
        .where(
          and(
            eq(schema.products.shopId, input.shopId),
            eq(schema.products.id, input.productId),
          ),
        )
        .limit(1);
      if (!row) throw new Error("ไม่พบสินค้า");
      if (!row.trackStock) throw new Error("สินค้านี้ไม่ได้ติดตามสต็อก");

      // Guard negative delta in SQL so concurrent sales can't take stock < 0.
      if (delta < 0) {
        const nextQty = stockAfter(row.stockQty, delta);
        void nextQty;
      }
      const [updated] = await tx
        .update(schema.products)
        .set({
          stockQty: sql`${schema.products.stockQty} + ${delta}`,
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(schema.products.shopId, input.shopId),
            eq(schema.products.id, input.productId),
            delta < 0
              ? sql`${schema.products.stockQty} >= ${-delta}`
              : sql`1 = 1`,
          ),
        )
        .returning();
      if (!updated) throw new Error("สต็อกไม่พอ");

      const [movement] = await tx
        .insert(schema.inventoryMovements)
        .values({
          shopId: input.shopId,
          productId: input.productId,
          productNameSnapshot: row.name,
          type: input.type,
          qtyDelta: delta,
          balanceAfter: updated.stockQty,
          unitCostSatang: input.unitCostSatang ?? null,
          note: input.note ?? null,
          performedBy: input.performedBy ?? null,
          idempotencyKey: input.idempotencyKey,
        })
        .returning();

      return { product: toProduct(updated), movement: toMovement(movement) };
    });
  }
}
