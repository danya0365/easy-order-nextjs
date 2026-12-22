import type { InventoryValuation, InventoryValuationRow } from "@/src/domain/entities";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import { isLowStock } from "@/src/domain/services/retail";
import { inventoryValueSatang } from "@/src/domain/services/profit";

/** Current stock value of tracked products at their unit cost. */
export class GetInventoryValuationUseCase {
  constructor(private readonly products: IProductRepository) {}

  async execute(shopId: string): Promise<InventoryValuation> {
    const products = (await this.products.listByShop(shopId)).filter(
      (p) => p.trackStock,
    );
    const rows: InventoryValuationRow[] = products
      .map((p) => ({
        productId: p.id,
        name: p.name,
        sku: p.sku,
        unit: p.unit,
        stockQty: p.stockQty,
        costSatang: p.costSatang,
        valueSatang: inventoryValueSatang(p.stockQty, p.costSatang),
        missingCost: p.costSatang === null,
        isLowStock: isLowStock(p),
      }))
      .sort(
        (a, b) =>
          b.valueSatang - a.valueSatang || a.name.localeCompare(b.name),
      );

    return {
      rows,
      totalUnits: rows.reduce((s, r) => s + Math.max(0, r.stockQty), 0),
      totalValueSatang: rows.reduce((s, r) => s + r.valueSatang, 0),
      trackedCount: rows.length,
      missingCostCount: rows.filter((r) => r.missingCost).length,
    };
  }
}
