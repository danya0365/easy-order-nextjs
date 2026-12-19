import type { Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";

export interface UpdatePrintModuleInput {
  printEnabled?: boolean;
}

/** Shop toggles the document printing service. Requires printAllowedByAdmin. */
export class UpdatePrintModuleSettingsUseCase {
  constructor(private readonly shops: IShopRepository) {}

  async execute(shopId: string, input: UpdatePrintModuleInput): Promise<Shop> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");
    if (!shop.printAllowedByAdmin) {
      throw new Error("แอดมินยังไม่อนุญาตให้ร้านนี้ใช้บริการพิมพ์เอกสาร");
    }
    const patch: UpdatePrintModuleInput = {};
    if (input.printEnabled !== undefined) {
      patch.printEnabled = input.printEnabled;
    }
    return this.shops.updateSettings(shopId, patch);
  }
}
