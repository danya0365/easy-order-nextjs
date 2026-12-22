import type { InventoryMovement, Product } from "@/src/domain/entities";
import type { IInventoryRepository } from "@/src/application/repositories/IInventoryRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";

/** All products for the shop's management page (including inactive). */
export class ListProductsUseCase {
  constructor(private readonly products: IProductRepository) {}

  async execute(shopId: string): Promise<Product[]> {
    return this.products.listByShop(shopId);
  }
}

/** Active products that can be sold (POS picker). */
export class ListSellableProductsUseCase {
  constructor(private readonly products: IProductRepository) {}

  async execute(shopId: string): Promise<Product[]> {
    return this.products.listActiveByShop(shopId);
  }
}

/** Newest-first stock ledger for the shop (optionally one product). */
export class ListInventoryMovementsUseCase {
  constructor(private readonly inventory: IInventoryRepository) {}

  async execute(
    shopId: string,
    opts: { productId?: string; limit?: number } = {},
  ): Promise<InventoryMovement[]> {
    return this.inventory.listByShop(shopId, opts);
  }
}
