import type {
  LuckyDrawBudgetConfig,
  LuckyDrawEligibilityConfig,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import {
  buildLuckyDrawPool,
  type LuckyDrawPoolResult,
} from "@/src/domain/services/lucky-draw-eligibility";
import { LuckyDrawServiceError } from "./lucky-draw-errors";
import { LuckyDrawPeriodDataLoader } from "./lucky-draw-period-data";
import { normalizeEligibilityConfig } from "./lucky-draw-validation";

export interface EntriesPreviewResult {
  periodStart: string;
  periodEnd: string;
  pool: LuckyDrawPoolResult;
}

/** Preview the eligible ticket pool for a period (no persistence). */
export class PreviewLuckyDrawEntriesUseCase {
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
    eligibilityConfig: LuckyDrawEligibilityConfig | unknown;
    startsAt: string;
    endsAt: string;
    now?: Date;
  }): Promise<EntriesPreviewResult> {
    const config = normalizeEligibilityConfig(input.eligibilityConfig);
    const startMs = Date.parse(input.startsAt);
    const endMs = Date.parse(input.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new LuckyDrawServiceError("invalid_input", "ช่วงเวลาไม่ถูกต้อง");
    }
    const nowMs = (input.now ?? new Date()).getTime();
    const clampedEnd = Math.min(endMs, Math.max(startMs, nowMs));
    const periodStart = new Date(startMs).toISOString();
    const periodEnd = new Date(clampedEnd).toISOString();
    if (clampedEnd <= startMs) {
      return {
        periodStart,
        periodEnd,
        pool: buildLuckyDrawPool([], config),
      };
    }
    const budgetStub: LuckyDrawBudgetConfig = {
      mode: "combined",
      modules: config.modules,
      ratioPercent: 0,
      minSatang: 0,
      maxSatang: 0,
    };
    const data = await this.loader.load(
      input.shopId,
      periodStart,
      periodEnd,
      budgetStub,
    );
    const pool = buildLuckyDrawPool(
      data.orders,
      config,
      data.refundedOrderIds,
    );
    return { periodStart, periodEnd, pool };
  }
}
