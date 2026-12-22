/**
 * Pure profit / inventory valuation helpers (no I/O).
 *
 * COGS uses the unit cost snapshotted on each order line; when a historical
 * line has no snapshot we fall back to the product's current cost. A missing
 * cost is never treated as zero silently — callers track it separately.
 */

/** Pick the effective unit cost for a sold line (snapshot first, fallback second). */
export function effectiveUnitCostSatang(
  snapshotSatang: number | null | undefined,
  fallbackSatang: number | null | undefined,
): number | null {
  if (typeof snapshotSatang === "number" && Number.isFinite(snapshotSatang)) {
    return Math.max(0, Math.trunc(snapshotSatang));
  }
  if (typeof fallbackSatang === "number" && Number.isFinite(fallbackSatang)) {
    return Math.max(0, Math.trunc(fallbackSatang));
  }
  return null;
}

/** Current stock value at cost; negative stock never adds value. */
export function inventoryValueSatang(
  stockQty: number,
  costSatang: number | null,
): number {
  if (costSatang === null || !Number.isFinite(costSatang)) return 0;
  const qty = Math.max(0, Math.trunc(stockQty));
  const cost = Math.max(0, Math.trunc(costSatang));
  return qty * cost;
}

/** Gross margin percentage rounded to one decimal; null when revenue <= 0. */
export function profitMarginPercent(
  profitSatang: number,
  revenueSatang: number,
): number | null {
  if (revenueSatang <= 0) return null;
  return Math.round((profitSatang / revenueSatang) * 1000) / 10;
}
