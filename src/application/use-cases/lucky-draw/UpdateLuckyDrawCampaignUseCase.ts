import type {
  LuckyDrawCampaign,
  LuckyDrawPrize,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type {
  ILuckyDrawRepository,
  UpdateLuckyDrawCampaignInput,
} from "@/src/application/repositories/ILuckyDrawRepository";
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

export interface UpdateLuckyDrawCampaignUseCaseInput {
  shopId: string;
  campaignId: string;
  title?: string;
  description?: string | null;
  scheduleType?: string;
  scheduleConfig?: unknown;
  startsAt?: string;
  endsAt?: string;
  eligibilityConfig?: unknown;
  budgetConfig?: unknown;
  claimDeadlineDays?: number;
  announcePublicly?: boolean;
  prizes?: unknown;
}

/**
 * Edit a campaign. While active/paused rules (schedule, period, eligibility,
 * budget, prizes, claim window) are locked — only title/description may change.
 */
export class UpdateLuckyDrawCampaignUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
  ) {}

  async execute(
    input: UpdateLuckyDrawCampaignUseCaseInput,
  ): Promise<{ campaign: LuckyDrawCampaign; prizes: LuckyDrawPrize[] }> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new LuckyDrawServiceError("not_found", "ไม่พบร้านค้า");
    const existing = await this.luckyDraw.findCampaignById(
      input.shopId,
      input.campaignId,
    );
    if (!existing) {
      throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");
    }
    const locked = existing.rulesLockedAt !== null;
    const touchesRules =
      input.scheduleType !== undefined ||
      input.scheduleConfig !== undefined ||
      input.startsAt !== undefined ||
      input.endsAt !== undefined ||
      input.eligibilityConfig !== undefined ||
      input.budgetConfig !== undefined ||
      input.claimDeadlineDays !== undefined ||
      input.announcePublicly !== undefined ||
      input.prizes !== undefined;
    if (locked && touchesRules) {
      throw new LuckyDrawServiceError(
        "rules_locked",
        "แคมเปญเปิดใช้งานแล้ว แก้ไขได้เฉพาะชื่อและรายละเอียด",
      );
    }

    const patch: UpdateLuckyDrawCampaignInput = {};
    if (input.title !== undefined) patch.title = assertCampaignTitle(input.title);
    if (input.description !== undefined) {
      patch.description = optionalDescription(input.description);
    }
    if (!locked) {
      if (input.scheduleType !== undefined) {
        patch.scheduleType = normalizeScheduleType(input.scheduleType);
      }
      if (input.scheduleConfig !== undefined || input.scheduleType !== undefined) {
        patch.scheduleConfig = normalizeScheduleConfig(
          patch.scheduleType ?? existing.scheduleType,
          input.scheduleConfig ?? existing.scheduleConfig,
        );
      }
      if (input.startsAt !== undefined || input.endsAt !== undefined) {
        const win = validateCampaignWindow(
          input.startsAt ?? existing.startsAt,
          input.endsAt ?? existing.endsAt,
        );
        patch.startsAt = win.startsAt;
        patch.endsAt = win.endsAt;
      }
      if (input.eligibilityConfig !== undefined) {
        patch.eligibilityConfig = normalizeEligibilityConfig(
          input.eligibilityConfig,
        );
      }
      if (input.budgetConfig !== undefined) {
        patch.budgetConfig = normalizeBudgetConfig(input.budgetConfig);
      }
      if (input.claimDeadlineDays !== undefined) {
        patch.claimDeadlineDays = normalizeClaimDeadlineDays(
          input.claimDeadlineDays,
        );
      }
      if (input.announcePublicly !== undefined) {
        patch.announcePublicly = input.announcePublicly;
      }
    }
    if (input.prizes !== undefined && !locked) {
      normalizePrizes(input.prizes);
    }

    const campaign = await this.luckyDraw.updateCampaign(
      input.shopId,
      input.campaignId,
      patch,
    );
    if (!campaign) throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");

    let prizes = await this.luckyDraw.listPrizes(input.shopId, campaign.id);
    if (input.prizes !== undefined && !locked) {
      prizes = await this.luckyDraw.replacePrizes(
        input.shopId,
        campaign.id,
        normalizePrizes(input.prizes),
      );
    }
    return { campaign, prizes };
  }
}
