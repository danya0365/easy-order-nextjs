import { nanoid } from "nanoid";

import type { Product } from "@/src/domain/entities";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import { isRetailEffective } from "@/src/domain/services/retail";

export interface CreateProductInput {
  shopId: string;
  sku?: string | null;
  barcode?: string | null;
  name: string;
  category?: string | null;
  priceSatang: number;
  costSatang?: number | null;
  unit?: string | null;
  imageUrl?: string | null;
  trackStock?: boolean;
  stockQty?: number;
  lowStockThreshold?: number;
  sortOrder?: number;
  performedBy?: string | null;
}

function cleanText(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s ? s : null;
}

/** Create a retail product; an initial stock quantity is recorded as a purchase movement. */
export class CreateProductUseCase {
  constructor(
    private readonly products: IProductRepository,
    private readonly shops: IShopRepository,
  ) {}

  async execute(input: CreateProductInput): Promise<Product> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");
    if (!isRetailEffective(shop)) {
      throw new Error("โมดูลขายปลีกยังไม่เปิดใช้งาน");
    }

    const name = input.name.trim();
    if (name.length < 1 || name.length > 80) {
      throw new Error("ชื่อสินค้าต้องยาว 1–80 ตัวอักษร");
    }
    const category = cleanText(input.category) ?? "";
    if (category.length > 40) throw new Error("หมวดหมู่ยาวเกินไป");
    const sku = cleanText(input.sku);
    const barcode = cleanText(input.barcode);
    if (sku && sku.length > 64) throw new Error("SKU ยาวเกินไป");
    if (barcode && barcode.length > 64) throw new Error("บาร์โค้ดยาวเกินไป");
    if (sku && (await this.products.findBySku(input.shopId, sku))) {
      throw new Error("SKU นี้มีอยู่แล้ว");
    }
    if (barcode && (await this.products.findByBarcode(input.shopId, barcode))) {
      throw new Error("บาร์โค้ดนี้มีอยู่แล้ว");
    }

    if (!Number.isInteger(input.priceSatang) || input.priceSatang < 0) {
      throw new Error("ราคาต้องเป็นจำนวนเต็มสตางค์ที่ไม่ติดลบ");
    }
    const costSatang = input.costSatang ?? null;
    if (costSatang !== null && (!Number.isInteger(costSatang) || costSatang < 0)) {
      throw new Error("ต้นทุนต้องเป็นจำนวนเต็มสตางค์ที่ไม่ติดลบ");
    }
    const unit = cleanText(input.unit) ?? "ชิ้น";
    if (unit.length > 20) throw new Error("หน่วยยาวเกินไป");

    const trackStock = input.trackStock ?? true;
    const initialStock = Math.trunc(input.stockQty ?? 0);
    if (!Number.isFinite(initialStock) || initialStock < 0) {
      throw new Error("จำนวนสต็อกเริ่มต้นไม่ถูกต้อง");
    }
    const threshold = Math.trunc(input.lowStockThreshold ?? 0);
    if (!Number.isFinite(threshold) || threshold < 0) {
      throw new Error("เกณฑ์สต็อกต่ำไม่ถูกต้อง");
    }

    const created = await this.products.create({
      shopId: input.shopId,
      sku,
      barcode,
      name,
      category,
      priceSatang: input.priceSatang,
      costSatang,
      unit,
      imageUrl: cleanText(input.imageUrl),
      trackStock,
      stockQty: 0,
      lowStockThreshold: threshold,
      sortOrder: Math.trunc(input.sortOrder ?? 0),
    });

    if (trackStock && initialStock > 0) {
      const res = await this.products.adjustStock({
        shopId: input.shopId,
        productId: created.id,
        type: "purchase",
        qtyDelta: initialStock,
        unitCostSatang: costSatang,
        note: "สต็อกเริ่มต้น",
        performedBy: input.performedBy ?? null,
        idempotencyKey: `initial:${created.id}:${nanoid()}`,
      });
      return res.product;
    }
    return created;
  }
}
