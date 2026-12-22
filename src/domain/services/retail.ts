import type { Product } from "../entities";

/** Retail module is live only when admin allowed AND shop enabled. */
export function isRetailEffective(shop: {
  retailAllowedByAdmin: boolean;
  retailEnabled: boolean;
}): boolean {
  return shop.retailAllowedByAdmin && shop.retailEnabled;
}

/** Can this product be sold right now? Inactive or out-of-stock (tracked) = no. */
export function isProductSellable(product: Pick<Product, "isActive" | "trackStock" | "stockQty">): boolean {
  if (!product.isActive) return false;
  if (!product.trackStock) return true;
  return product.stockQty > 0;
}

/** Stock quantity after applying a signed delta; never below zero. */
export function stockAfter(currentQty: number, qtyDelta: number): number {
  const cur = Math.max(0, Math.trunc(currentQty));
  const delta = Math.trunc(qtyDelta);
  const next = cur + delta;
  if (next < 0) throw new Error("สต็อกไม่พอ");
  return next;
}

/** Is the product at/below its low-stock threshold (tracked items only)? */
export function isLowStock(
  product: Pick<Product, "trackStock" | "stockQty" | "lowStockThreshold">,
): boolean {
  if (!product.trackStock) return false;
  return product.stockQty <= Math.max(0, product.lowStockThreshold);
}

/** Did this stock change cross into the low-stock zone (not already low)? */
export function crossedLowStock(
  beforeQty: number,
  afterQty: number,
  threshold: number,
): boolean {
  const t = Math.max(0, threshold);
  return beforeQty > t && afterQty <= t;
}
