import type { Product } from "@/src/domain/entities";
import type {
  IProductRepository,
  UpdateProductInput,
} from "@/src/application/repositories/IProductRepository";

export interface UpdateProductUseCaseInput {
  sku?: string | null;
  barcode?: string | null;
  name?: string;
  category?: string | null;
  priceSatang?: number;
  costSatang?: number | null;
  unit?: string | null;
  imageUrl?: string | null;
  isActive?: boolean;
  trackStock?: boolean;
  lowStockThreshold?: number;
  sortOrder?: number;
}

function cleanText(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s ? s : null;
}

/** Edit a retail product (shop-scoped). Stock quantity is NOT changed here. */
export class UpdateProductUseCase {
  constructor(private readonly products: IProductRepository) {}

  async execute(
    shopId: string,
    productId: string,
    input: UpdateProductUseCaseInput,
  ): Promise<Product> {
    const existing = await this.products.findById(shopId, productId);
    if (!existing) throw new Error("ไม่พบสินค้า");

    const patch: UpdateProductInput = {};

    if (input.name !== undefined) {
      const name = input.name.trim();
      if (name.length < 1 || name.length > 80) {
        throw new Error("ชื่อสินค้าต้องยาว 1–80 ตัวอักษร");
      }
      patch.name = name;
    }
    if (input.category !== undefined) {
      const category = cleanText(input.category) ?? "";
      if (category.length > 40) throw new Error("หมวดหมู่ยาวเกินไป");
      patch.category = category;
    }
    if (input.sku !== undefined) {
      const sku = cleanText(input.sku);
      if (sku && sku.length > 64) throw new Error("SKU ยาวเกินไป");
      if (sku && sku !== existing.sku) {
        const dup = await this.products.findBySku(shopId, sku);
        if (dup && dup.id !== productId) throw new Error("SKU นี้มีอยู่แล้ว");
      }
      patch.sku = sku;
    }
    if (input.barcode !== undefined) {
      const barcode = cleanText(input.barcode);
      if (barcode && barcode.length > 64) throw new Error("บาร์โค้ดยาวเกินไป");
      if (barcode && barcode !== existing.barcode) {
        const dup = await this.products.findByBarcode(shopId, barcode);
        if (dup && dup.id !== productId) throw new Error("บาร์โค้ดนี้มีอยู่แล้ว");
      }
      patch.barcode = barcode;
    }
    if (input.priceSatang !== undefined) {
      if (!Number.isInteger(input.priceSatang) || input.priceSatang < 0) {
        throw new Error("ราคาต้องเป็นจำนวนเต็มสตางค์ที่ไม่ติดลบ");
      }
      patch.priceSatang = input.priceSatang;
    }
    if (input.costSatang !== undefined) {
      if (
        input.costSatang !== null &&
        (!Number.isInteger(input.costSatang) || input.costSatang < 0)
      ) {
        throw new Error("ต้นทุนต้องเป็นจำนวนเต็มสตางค์ที่ไม่ติดลบ");
      }
      patch.costSatang = input.costSatang;
    }
    if (input.unit !== undefined) {
      const unit = cleanText(input.unit) ?? "ชิ้น";
      if (unit.length > 20) throw new Error("หน่วยยาวเกินไป");
      patch.unit = unit;
    }
    if (input.imageUrl !== undefined) {
      patch.imageUrl = cleanText(input.imageUrl);
    }
    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.trackStock !== undefined) patch.trackStock = input.trackStock;
    if (input.lowStockThreshold !== undefined) {
      const threshold = Math.trunc(input.lowStockThreshold);
      if (!Number.isFinite(threshold) || threshold < 0) {
        throw new Error("เกณฑ์สต็อกต่ำไม่ถูกต้อง");
      }
      patch.lowStockThreshold = threshold;
    }
    if (input.sortOrder !== undefined) {
      patch.sortOrder = Math.trunc(input.sortOrder);
    }

    return this.products.update(shopId, productId, patch);
  }
}
