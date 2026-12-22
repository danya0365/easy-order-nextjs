import type {
  InventoryMovement,
  InventoryMovementType,
  Product,
} from "@/src/domain/entities";

export interface CreateProductInput {
  shopId: string;
  sku?: string | null;
  barcode?: string | null;
  name: string;
  category?: string;
  priceSatang: number;
  costSatang?: number | null;
  unit?: string;
  imageUrl?: string | null;
  trackStock?: boolean;
  stockQty?: number;
  lowStockThreshold?: number;
  sortOrder?: number;
}

export interface UpdateProductInput {
  sku?: string | null;
  barcode?: string | null;
  name?: string;
  category?: string;
  priceSatang?: number;
  costSatang?: number | null;
  unit?: string;
  imageUrl?: string | null;
  isActive?: boolean;
  trackStock?: boolean;
  lowStockThreshold?: number;
  sortOrder?: number;
}

export interface AdjustStockInput {
  shopId: string;
  productId: string;
  type: Extract<InventoryMovementType, "purchase" | "adjust" | "waste" | "return">;
  /** Signed delta; must not take the stock below zero. */
  qtyDelta: number;
  unitCostSatang?: number | null;
  note?: string | null;
  performedBy?: string | null;
  idempotencyKey: string;
}

export interface IProductRepository {
  create(input: CreateProductInput): Promise<Product>;
  update(
    shopId: string,
    id: string,
    patch: UpdateProductInput,
  ): Promise<Product>;
  findById(shopId: string, id: string): Promise<Product | null>;
  findBySku(shopId: string, sku: string): Promise<Product | null>;
  findByBarcode(shopId: string, barcode: string): Promise<Product | null>;
  /** All products of the shop (including inactive), for management. */
  listByShop(shopId: string): Promise<Product[]>;
  /** Active products (for POS / sale), sorted by sortOrder then name. */
  listActiveByShop(shopId: string): Promise<Product[]>;
  listByIds(shopId: string, ids: string[]): Promise<Product[]>;
  /** Tracked products at/below their low-stock threshold. */
  listLowStock(shopId: string): Promise<Product[]>;
  /** Atomically apply a stock delta + append the movement ledger row. */
  adjustStock(
    input: AdjustStockInput,
  ): Promise<{ product: Product; movement: InventoryMovement }>;
}
