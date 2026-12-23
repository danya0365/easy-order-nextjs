import type {
  PublicLuckyDrawWinner,
  Shop,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import {
  maskedCustomerName,
  maskLuckyDrawPhone,
} from "@/src/domain/services/lucky-draw-eligibility";

/** Public masked winners list for `/s/[slug]/winners`. */
export class GetPublicWinnersUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
  ) {}

  async execute(
    slug: string,
  ): Promise<{ shop: Shop; winners: PublicLuckyDrawWinner[] } | null> {
    const shop = await this.shops.findBySlug(slug);
    if (!shop) return null;
    if (!isLuckyDrawEffective(shop)) {
      return { shop, winners: [] };
    }
    const rows = await this.luckyDraw.listPublicWinnerViews(shop.id, 100);
    return {
      shop,
      winners: rows.map((w) => ({
        id: w.id,
        displayName: maskedCustomerName(w.customerNameSnapshot),
        maskedPhone: maskLuckyDrawPhone(w.customerPhoneSnapshot),
        prizeName: w.prizeName,
        campaignTitle: w.campaignTitle,
        drawnAt: w.createdAt,
      })),
    };
  }
}
