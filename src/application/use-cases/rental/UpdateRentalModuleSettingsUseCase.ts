import type { Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";

export interface UpdateRentalModuleInput {
  rentalEnabled?: boolean;
  rentalBookingRequireApproval?: boolean;
  rentalBookingDepositSatang?: number;
}

/** Shop toggles the rental (PS5 / hourly equipment) module + booking policy. */
export class UpdateRentalModuleSettingsUseCase {
  constructor(private readonly shops: IShopRepository) {}

  async execute(shopId: string, input: UpdateRentalModuleInput): Promise<Shop> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new Error("ไม่พบร้านค้า");
    if (!shop.rentalAllowedByAdmin) {
      throw new Error("แอดมินยังไม่อนุญาตให้ร้านนี้ใช้โมดูลให้เช่า");
    }
    if (
      input.rentalBookingDepositSatang !== undefined &&
      (!Number.isInteger(input.rentalBookingDepositSatang) ||
        input.rentalBookingDepositSatang < 0 ||
        input.rentalBookingDepositSatang > 10_000_000)
    ) {
      throw new Error("จำนวนมัดจำไม่ถูกต้อง");
    }
    if (
      input.rentalBookingDepositSatang !== undefined &&
      input.rentalBookingDepositSatang > 0 &&
      !shop.promptpayTarget
    ) {
      throw new Error("ต้องตั้งค่า PromptPay ของร้านก่อนเปิดใช้มัดจำ");
    }
    const patch: UpdateRentalModuleInput = {};
    if (input.rentalEnabled !== undefined) {
      patch.rentalEnabled = input.rentalEnabled;
    }
    if (input.rentalBookingRequireApproval !== undefined) {
      patch.rentalBookingRequireApproval = input.rentalBookingRequireApproval;
    }
    if (input.rentalBookingDepositSatang !== undefined) {
      patch.rentalBookingDepositSatang = input.rentalBookingDepositSatang;
    }
    return this.shops.updateSettings(shopId, patch);
  }
}
