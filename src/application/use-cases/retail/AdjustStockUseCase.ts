import { nanoid } from "nanoid";

import type { InventoryMovement, InventoryMovementType, Product } from "@/src/domain/entities";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";

export interface AdjustStockUseCaseInput {
  shopId: string;
  productId: string;
  type: Extract<InventoryMovementType, "purchase" | "adjust" | "waste" | "return">;
  qtyDelta: number;
  unitCostSatang?: number | null;
  note?: string | null;
  performedBy?: string | null;
}

/** Manually adjust stock (restock / waste / correction) — appends a ledger row. */
export class AdjustStockUseCase {
  constructor(private readonly products: IProductRepository) {}

  async execute(
    input: AdjustStockUseCaseInput,
  ): Promise<{ product: Product; movement: InventoryMovement }> {
    const product = await this.products.findById(input.shopId, input.productId);
    if (!product) throw new Error("ไม่พบสินค้า");
    if (!product.trackStock) throw new Error("สินค้านี้ไม่ได้ติดตามสต็อก");

    const delta = Math.trunc(input.qtyDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      throw new Error("จำนวนที่ปรับต้องไม่เป็นศูนย์");
    }
    if (input.type === "purchase" && delta < 0) {
      throw new Error("รับเข้าสต็อกต้องเป็นจำนวนบวก");
    }
    if (input.type === "return" && delta < 0) {
      throw new Error("คืนเข้าสต็อกต้องเป็นจำนวนบวก");
    }
    if (input.type === "waste" && delta > 0) {
      throw new Error("ตัดของเสียต้องเป็นจำนวนลบ");
    }
    if (
      input.unitCostSatang !== undefined &&
      input.unitCostSatang !== null &&
      (!Number.isInteger(input.unitCostSatang) || input.unitCostSatang < 0)
    ) {
      throw new Error("ต้นทุนต่อหน่วยไม่ถูกต้อง");
    }
    const note = (input.note ?? "").trim();
    if (note.length > 200) throw new Error("หมายเหตุยาวเกินไป");

    return this.products.adjustStock({
      shopId: input.shopId,
      productId: input.productId,
      type: input.type,
      qtyDelta: delta,
      unitCostSatang: input.unitCostSatang ?? null,
      note: note || null,
      performedBy: input.performedBy ?? null,
      idempotencyKey: `manual:${nanoid()}`,
    });
  }
}
