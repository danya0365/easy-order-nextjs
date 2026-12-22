import type { Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";

export interface UpdateRetailModuleInput {
  retailEnabled?: boolean;
}

/** Shop toggles the retail (drinks/snacks) module. Requires retailAllowedByAdmin. */
export class UpdateRetailModuleSettingsUseCase {
  constructor(private readonly shops: IShopRepository) {}

  async execute(shopId: string, input: UpdateRetailModuleInput): Promise<Shop> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");
    if (!shop.retailAllowedByAdmin) {
      throw new Error("แอดมินยังไม่อนุญาตให้ร้านนี้ใช้โมดูลขายปลีก");
    }
    const patch: UpdateRetailModuleInput = {};
    if (input.retailEnabled !== undefined) {
      patch.retailEnabled = input.retailEnabled;
    }
    return this.shops.updateSettings(shopId, patch);
  }
}
