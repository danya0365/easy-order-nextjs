import type { ILuckyDrawRepository } from "@/src/application/repositories/ILuckyDrawRepository";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ISubscriptionRepository } from "@/src/application/repositories/ISubscriptionRepository";
import { isLuckyDrawEffective } from "@/src/domain/services/lucky-draw-gates";
import { dueMonthlyPeriods } from "@/src/domain/services/lucky-draw-period";
import { GetBillingStateUseCase } from "@/src/application/use-cases/billing/GetBillingStateUseCase";
import { ExecuteLuckyDrawUseCase } from "./ExecuteLuckyDrawUseCase";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

export interface ScheduledRunResult {
  campaignsChecked: number;
  periodsDue: number;
  drawn: number;
  skippedNoEntries: number;
  skippedShopInactive: number;
  skippedModuleDisabled: number;
  failed: number;
  errors: Array<{ campaignId: string; periodKey: string; message: string }>;
}

/**
 * Cron entry: catch up due monthly draws. Idempotent per (campaign, periodKey);
 * paused/suspended/disabled shops are skipped. Each due period is executed as
 * its own atomic draw (unique index guards concurrent cron runs).
 */
export class RunScheduledLuckyDrawsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly subscriptions: ISubscriptionRepository,
    private readonly luckyDraw: ILuckyDrawRepository,
    private readonly executor: ExecuteLuckyDrawUseCase,
  ) {}

  async execute(now: Date = new Date()): Promise<ScheduledRunResult> {
    const result: ScheduledRunResult = {
      campaignsChecked: 0,
      periodsDue: 0,
      drawn: 0,
      skippedNoEntries: 0,
      skippedShopInactive: 0,
      skippedModuleDisabled: 0,
      failed: 0,
      errors: [],
    };
    const campaigns = await this.luckyDraw.listActiveMonthlyCampaigns();
    const billing = new GetBillingStateUseCase(
      this.shops,
      this.subscriptions,
    );

    for (const campaign of campaigns) {
      result.campaignsChecked++;
      const shop = await this.shops.findById(campaign.shopId);
      if (!shop || !isLuckyDrawEffective(shop)) {
        result.skippedModuleDisabled++;
        continue;
      }
      const state = await billing.execute(campaign.shopId);
      if (state.status.isPaused || state.status.isSuspended) {
        result.skippedShopInactive++;
        continue;
      }
      const existingDraws = await this.luckyDraw.listDrawsByCampaign(
        campaign.shopId,
        campaign.id,
      );
      const existingKeys = new Set(existingDraws.map((d) => d.periodKey));
      const due = dueMonthlyPeriods(campaign, now, existingKeys);
      for (const period of due) {
        result.periodsDue++;
        try {
          const out = await this.executor.execute({
            shopId: campaign.shopId,
            campaignId: campaign.id,
            trigger: "cron",
            actorId: null,
            now,
            period: {
              periodKey: period.periodKey,
              periodStart: period.periodStart,
              periodEnd: period.periodEnd,
              scheduledFor: period.scheduledFor,
            },
          });
          if (out.draw.status === "skipped_no_entries") {
            result.skippedNoEntries++;
          } else {
            result.drawn++;
          }
        } catch (e) {
          if (e instanceof LuckyDrawServiceError && e.code === "already_drawn") {
            continue;
          }
          result.failed++;
          result.errors.push({
            campaignId: campaign.id,
            periodKey: period.periodKey,
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
    }
    return result;
  }
}
