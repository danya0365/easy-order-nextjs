import type { Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

/** Shop toggles the lucky draw rewards module (requires admin allow). */
export class UpdateLuckyDrawModuleSettingsUseCase {
  constructor(private readonly shops: IShopRepository) {}

  async execute(
    shopId: string,
    input: { luckyDrawEnabled?: boolean },
  ): Promise<Shop> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new LuckyDrawServiceError("not_found", "ไม่พบร้านค้า");
    if (!shop.luckyDrawAllowedByAdmin) {
      throw new LuckyDrawServiceError(
        "module_disabled",
        "แอดมินยังไม่อนุญาตให้ร้านนี้ใช้โมดูลลุ้นโชคลูกค้า",
      );
    }
    if (input.luckyDrawEnabled === undefined) return shop;
    return this.shops.updateSettings(shopId, {
      luckyDrawEnabled: input.luckyDrawEnabled,
    });
  }
}
