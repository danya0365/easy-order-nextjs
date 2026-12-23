import type {
  LuckyDrawCampaign,
  LuckyDrawWinnerView,
  Shop,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import { normalizePhone } from "@/src/domain/services/phone";

export interface CustomerLuckyDrawOverview {
  shop: Shop;
  campaigns: LuckyDrawCampaign[];
  myRewards: LuckyDrawWinnerView[];
}

/**
 * Customer-facing lucky draw summary for `/s/[slug]`: active campaigns for the
 * banner + the device-linked member's own prizes (claim codes included).
 */
export class GetCustomerLuckyDrawOverviewUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
    private readonly devices: ICustomerDeviceRepository,
  ) {}

  async execute(
    slug: string,
    token: string | null,
  ): Promise<CustomerLuckyDrawOverview | null> {
    const shop = await this.shops.findBySlug(slug);
    if (!shop) return null;
    if (!isLuckyDrawEffective(shop)) {
      return { shop, campaigns: [], myRewards: [] };
    }
    const campaigns = await this.luckyDraw.listActiveCampaignsByShop(shop.id);
    let myRewards: LuckyDrawWinnerView[] = [];
    if (token) {
      const found = await this.devices.findByToken(token);
      if (found && found.customer.shopId === shop.id) {
        myRewards = await this.luckyDraw.listWinnerViewsForCustomer(shop.id, {
          customerId: found.customer.id,
          phone: normalizePhone(found.customer.phone),
        });
      }
    }
    return { shop, campaigns, myRewards };
  }
}
