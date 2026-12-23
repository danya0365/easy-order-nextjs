import type {
  LuckyDrawBudgetConfig,
  LuckyDrawBudgetSnapshot,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import {
  isLuckyDrawOverBudget,
  luckyDrawPrizeTotalSatang,
  recommendLuckyDrawBudget,
  type LuckyDrawModuleProfit,
} from "@/src/domain/services/lucky-draw-budget";
import { LuckyDrawServiceError } from "./lucky-draw-errors";
import { LuckyDrawPeriodDataLoader } from "./lucky-draw-period-data";
import { normalizeBudgetConfig } from "./lucky-draw-validation";

export interface BudgetPreviewResult {
  periodStart: string;
  periodEnd: string;
  moduleProfits: LuckyDrawModuleProfit[];
  budget: LuckyDrawBudgetSnapshot;
  missingCostQuantity: number;
}

export class PreviewLuckyDrawBudgetUseCase {
  private readonly loader: LuckyDrawPeriodDataLoader;

  constructor(
    orders: IOrderRepository,
    payments: IOrderPaymentRepository,
    products: IProductRepository,
    menuItems: IMenuItemRepository,
  ) {
    this.loader = new LuckyDrawPeriodDataLoader(
      orders,
      payments,
      products,
      menuItems,
    );
  }

  async execute(input: {
    shopId: string;
    budgetConfig: LuckyDrawBudgetConfig | unknown;
    startsAt: string;
    endsAt: string;
    prizes?: readonly { valueSatang: number; quantity: number }[];
    overrideReason?: string | null;
    now?: Date;
  }): Promise<BudgetPreviewResult> {
    const config = normalizeBudgetConfig(input.budgetConfig);
    const startMs = Date.parse(input.startsAt);
    const endMs = Date.parse(input.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new LuckyDrawServiceError("invalid_input", "ช่วงเวลาไม่ถูกต้อง");
    }
    const nowMs = (input.now ?? new Date()).getTime();
    const clampedEnd = Math.min(endMs, Math.max(startMs, nowMs));
    const periodStart = new Date(startMs).toISOString();
    const periodEnd = new Date(clampedEnd).toISOString();

    const prizeTotalSatang = luckyDrawPrizeTotalSatang(input.prizes ?? []);
    if (clampedEnd <= startMs) {
      const recommendation = recommendLuckyDrawBudget(config, []);
      return {
        periodStart,
        periodEnd,
        moduleProfits: [],
        budget: {
          mode: config.mode,
          modules: config.modules,
          ratioPercent: config.ratioPercent,
          minSatang: config.minSatang,
          maxSatang: config.maxSatang,
          moduleRows: recommendation.moduleRows,
          recommendedBudgetSatang: recommendation.recommendedBudgetSatang,
          prizeTotalSatang,
          overBudget: isLuckyDrawOverBudget(
            prizeTotalSatang,
            recommendation.recommendedBudgetSatang,
          ),
          overrideReason:
            config.overrideReason ?? input.overrideReason ?? null,
          estimatedCostPercents: config.estimatedCostPercents ?? {},
          missingCostQuantity: 0,
        },
        missingCostQuantity: 0,
      };
    }

    const data = await this.loader.load(
      input.shopId,
      periodStart,
      periodEnd,
      config,
    );
    const recommendation = recommendLuckyDrawBudget(config, data.moduleProfits);
    const missingCostQuantity = data.moduleProfits.reduce(
      (s, p) => s + p.missingCostQuantity,
      0,
    );
    const budget: LuckyDrawBudgetSnapshot = {
      mode: config.mode,
      modules: config.modules,
      ratioPercent: config.ratioPercent,
      minSatang: config.minSatang,
      maxSatang: config.maxSatang,
      moduleRows: recommendation.moduleRows,
      recommendedBudgetSatang: recommendation.recommendedBudgetSatang,
      prizeTotalSatang,
      overBudget: isLuckyDrawOverBudget(
        prizeTotalSatang,
        recommendation.recommendedBudgetSatang,
      ),
      overrideReason: config.overrideReason ?? input.overrideReason ?? null,
      estimatedCostPercents: config.estimatedCostPercents ?? {},
      missingCostQuantity,
    };
    return {
      periodStart,
      periodEnd,
      moduleProfits: data.moduleProfits,
      budget,
      missingCostQuantity,
    };
  }
}
