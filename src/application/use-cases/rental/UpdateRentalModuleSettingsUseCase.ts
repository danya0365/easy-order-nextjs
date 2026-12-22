import type { Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";

export interface UpdateRentalModuleInput {
  rentalEnabled?: boolean;
}

/** Shop toggles the rental (PS5 / hourly equipment) module. Requires admin allow. */
export class UpdateRentalModuleSettingsUseCase {
  constructor(private readonly shops: IShopRepository) {}

  async execute(shopId: string, input: UpdateRentalModuleInput): Promise<Shop> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");
    if (!shop.rentalAllowedByAdmin) {
      throw new Error("แอดมินยังไม่อนุญาตให้ร้านนี้ใช้โมดูลให้เช่า");
    }
    const patch: UpdateRentalModuleInput = {};
    if (input.rentalEnabled !== undefined) {
      patch.rentalEnabled = input.rentalEnabled;
    }
    return this.shops.updateSettings(shopId, patch);
  }
}
