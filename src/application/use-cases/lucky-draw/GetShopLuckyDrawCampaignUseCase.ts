import type {
  LuckyDrawCampaign,
  LuckyDrawCampaignSummary,
  LuckyDrawDraw,
  LuckyDrawDrawCandidate,
  LuckyDrawPrize,
  LuckyDrawWinnerView,
} from "@/src/domain/entities";
import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

export class ListShopLuckyDrawCampaignsUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  execute(shopId: string): Promise<LuckyDrawCampaignSummary[]> {
    return this.luckyDraw.listCampaignSummaries(shopId);
  }
}

export interface ShopLuckyDrawCampaignDetail {
  campaign: LuckyDrawCampaign;
  prizes: LuckyDrawPrize[];
  draws: Array<{ draw: LuckyDrawDraw; winners: LuckyDrawWinnerView[] }>;
  latestCandidates: LuckyDrawDrawCandidate[];
}

export class GetShopLuckyDrawCampaignUseCase {
  constructor(private readonly luckyDraw: ILuckyDrawRepository) {}

  async execute(
    shopId: string,
    campaignId: string,
  ): Promise<ShopLuckyDrawCampaignDetail> {
    const campaign = await this.luckyDraw.findCampaignById(shopId, campaignId);
    if (!campaign) {
      throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");
    }
    const [prizes, draws] = await Promise.all([
      this.luckyDraw.listPrizes(shopId, campaignId),
      this.luckyDraw.listDrawsByCampaign(shopId, campaignId),
    ]);
    const withWinners = await Promise.all(
      draws.map(async (draw) => ({
        draw,
        winners: await this.luckyDraw.listWinnerViewsByDraw(shopId, draw.id),
      })),
    );
    const latest = draws[0];
    const latestCandidates = latest
      ? await this.luckyDraw.listCandidates(shopId, latest.id)
      : [];
    return {
      campaign,
      prizes,
      draws: withWinners,
      latestCandidates,
    };
  }
}
