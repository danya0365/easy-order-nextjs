import type { InventoryMovement } from "@/src/domain/entities";

export interface ListInventoryMovementsOpts {
  productId?: string;
  limit?: number;
}

export interface IInventoryRepository {
  /** Newest-first stock ledger for a shop (optionally one product). */
  listByShop(
    shopId: string,
    opts?: ListInventoryMovementsOpts,
  ): Promise<InventoryMovement[]>;
}
