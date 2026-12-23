import type {
  LuckyDrawCampaign,
  LuckyDrawCampaignStatus,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type {
  ILuckyDrawRepository,
} from "@/src/application/repositories/ILuckyDrawRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import { PreviewLuckyDrawBudgetUseCase } from "./PreviewLuckyDrawBudgetUseCase";
import { LuckyDrawServiceError } from "./lucky-draw-errors";
import {
  assertModulesOverlap,
  periodsOverlap,
} from "./lucky-draw-validation";

export type LuckyDrawStatusAction = "activate" | "pause" | "resume" | "archive" | "end";

const TARGET: Record<LuckyDrawStatusAction, LuckyDrawCampaignStatus> = {
  activate: "active",
  pause: "paused",
  resume: "active",
  archive: "archived",
  end: "ended",
};

const ALLOWED_FROM: Record<LuckyDrawStatusAction, LuckyDrawCampaignStatus[]> = {
  activate: ["draft"],
  pause: ["active"],
  resume: ["paused"],
  archive: ["draft", "active", "paused", "ended"],
  end: ["active", "paused"],
};

export class SetLuckyDrawCampaignStatusUseCase {
  private readonly budgetPreview?: PreviewLuckyDrawBudgetUseCase;

  constructor(
    private readonly shops: IShopRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
    orders?: IOrderRepository,
    payments?: IOrderPaymentRepository,
    products?: IProductRepository,
    menuItems?: IMenuItemRepository,
  ) {
    if (orders && payments && products && menuItems) {
      this.budgetPreview = new PreviewLuckyDrawBudgetUseCase(
        orders,
        payments,
        products,
        menuItems,
      );
    }
  }

  async execute(input: {
    shopId: string;
    campaignId: string;
    action: LuckyDrawStatusAction;
    now?: Date;
  }): Promise<LuckyDrawCampaign> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new LuckyDrawServiceError("not_found", "ไม่พบร้านค้า");
    if (!isLuckyDrawEffective(shop)) {
      throw new LuckyDrawServiceError(
        "module_disabled",
        "โมดูลลุ้นโชคลูกค้ายังไม่เปิดใช้งาน",
      );
    }
    const campaign = await this.luckyDraw.findCampaignById(
      input.shopId,
      input.campaignId,
    );
    if (!campaign) throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");
    if (!ALLOWED_FROM[input.action].includes(campaign.status)) {
      throw new LuckyDrawServiceError(
        "invalid_status",
        "ไม่สามารถเปลี่ยนสถานะแคมเปญนี้ได้",
      );
    }

    const nowIso = (input.now ?? new Date()).toISOString();
    if (input.action === "activate" || input.action === "resume") {
      const prizes = await this.luckyDraw.listPrizes(
        input.shopId,
        campaign.id,
      );
      if (prizes.length === 0) {
        throw new LuckyDrawServiceError(
          "no_prizes",
          "กรุณาเพิ่มรางวัลก่อนเปิดใช้งานแคมเปญ",
        );
      }
      if (this.budgetPreview) {
        const preview = await this.budgetPreview.execute({
          shopId: input.shopId,
          budgetConfig: campaign.budgetConfig,
          startsAt: campaign.startsAt,
          endsAt: campaign.endsAt,
          prizes,
          now: input.now ?? new Date(),
        });
        if (
          preview.budget.overBudget &&
          !campaign.budgetConfig.overrideReason &&
          !preview.budget.overrideReason
        ) {
          throw new LuckyDrawServiceError(
            "override_reason_required",
            "มูลค่ารางวัลเกินงบแนะนำ กรุณาระบุเหตุผลการใช้งบเกินแนะนำก่อนเปิดใช้งาน",
          );
        }
      }
      const active = await this.luckyDraw.listActiveCampaignsByShop(
        input.shopId,
      );
      for (const other of active) {
        if (other.id === campaign.id) continue;
        const overlap =
          periodsOverlap(
            campaign.startsAt,
            campaign.endsAt,
            other.startsAt,
            other.endsAt,
          ) &&
          assertModulesOverlap(
            campaign.budgetConfig.modules,
            other.budgetConfig.modules,
          );
        if (overlap) {
          throw new LuckyDrawServiceError(
            "overlap",
            "มีแคมเปญที่เปิดใช้งานอยู่ในช่วงเวลาและโมดูลเดียวกันแล้ว",
          );
        }
      }
    }

    const updated = await this.luckyDraw.setCampaignStatus(
      input.shopId,
      campaign.id,
      TARGET[input.action],
      input.action === "activate" && campaign.rulesLockedAt === null
        ? { rulesLockedAt: nowIso }
        : undefined,
    );
    if (!updated) throw new LuckyDrawServiceError("not_found", "ไม่พบแคมเปญ");
    return updated;
  }
}
