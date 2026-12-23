import type {
  LuckyDrawCampaign,
  LuckyDrawPrize,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type {
  ILuckyDrawRepository,
  LuckyDrawPrizeInput,
} from "@/src/application/repositories/ILuckyDrawRepository";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import { LuckyDrawServiceError } from "./lucky-draw-errors";
import {
  assertCampaignTitle,
  normalizeBudgetConfig,
  normalizeClaimDeadlineDays,
  normalizeEligibilityConfig,
  normalizePrizes,
  normalizeScheduleConfig,
  normalizeScheduleType,
  optionalDescription,
  validateCampaignWindow,
} from "./lucky-draw-validation";

export interface CreateLuckyDrawCampaignUseCaseInput {
  shopId: string;
  title: string;
  description?: string | null;
  scheduleType: string;
  scheduleConfig?: unknown;
  startsAt: string;
  endsAt: string;
  eligibilityConfig: unknown;
  budgetConfig: unknown;
  claimDeadlineDays?: number;
  announcePublicly?: boolean;
  prizes: unknown;
  createdBy?: string | null;
}

export class CreateLuckyDrawCampaignUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
  ) {}

  async execute(
    input: CreateLuckyDrawCampaignUseCaseInput,
  ): Promise<{ campaign: LuckyDrawCampaign; prizes: LuckyDrawPrize[] }> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new LuckyDrawServiceError("not_found", "ไม่พบร้านค้า");
    if (!isLuckyDrawEffective(shop)) {
      throw new LuckyDrawServiceError(
        "module_disabled",
        "โมดูลลุ้นโชคลูกค้ายังไม่เปิดใช้งาน",
      );
    }

    const title = assertCampaignTitle(input.title);
    const description = optionalDescription(input.description);
    const scheduleType = normalizeScheduleType(input.scheduleType);
    const scheduleConfig = normalizeScheduleConfig(
      scheduleType,
      input.scheduleConfig,
    );
    const { startsAt, endsAt } = validateCampaignWindow(
      input.startsAt,
      input.endsAt,
    );
    const eligibilityConfig = normalizeEligibilityConfig(
      input.eligibilityConfig,
    );
    const budgetConfig = normalizeBudgetConfig(input.budgetConfig);
    const claimDeadlineDays = normalizeClaimDeadlineDays(
      input.claimDeadlineDays,
    );
    const prizes: LuckyDrawPrizeInput[] = normalizePrizes(input.prizes);

    const campaign = await this.luckyDraw.createCampaign({
      shopId: input.shopId,
      title,
      description,
      scheduleType,
      scheduleConfig,
      startsAt,
      endsAt,
      eligibilityConfig,
      budgetConfig,
      claimDeadlineDays,
      announcePublicly: input.announcePublicly !== false,
      createdBy: input.createdBy ?? null,
    });
    const savedPrizes = await this.luckyDraw.replacePrizes(
      input.shopId,
      campaign.id,
      prizes,
    );
    return { campaign, prizes: savedPrizes };
  }
}
