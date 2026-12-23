export type LuckyDrawModuleKey = "menu" | "product" | "print" | "rental";

export interface LuckyDrawPrizeFormRow {
  name: string;
  description?: string;
  quantity: number;
  valueBaht: number;
}

export interface LuckyDrawPreviewInput {
  startsAtLocal: string;
  endsAtLocal: string;
  modules: LuckyDrawModuleKey[];
  ticketBasis: "per_order" | "per_spend";
  stepBaht: number;
  maxTicketsPerCustomer: number;
  budgetMode: "combined" | "per_module";
  budgetModules: LuckyDrawModuleKey[];
  ratioPercent: number;
  minBaht: number;
  maxBaht: number;
  estimatedCostPrintPercent?: number;
  estimatedCostRentalPercent?: number;
  overrideReason?: string;
  prizes: LuckyDrawPrizeFormRow[];
}

export interface LuckyDrawCampaignFormInput extends LuckyDrawPreviewInput {
  title: string;
  description?: string;
  scheduleType: "manual" | "monthly";
  scheduleDayOfMonth?: number;
  scheduleTime?: string;
  claimDeadlineDays: number;
  announcePublicly: boolean;
}

export interface LuckyDrawPreviewResult {
  periodStart: string;
  periodEnd: string;
  budget: {
    mode: "combined" | "per_module";
    recommendedBudgetSatang: number;
    prizeTotalSatang: number;
    overBudget: boolean;
    minSatang: number;
    maxSatang: number;
    ratioPercent: number;
    missingCostQuantity: number;
    moduleRows: Array<{
      module: LuckyDrawModuleKey;
      profitSatang: number;
      ratioPercent: number;
      rawBudgetSatang: number;
      budgetSatang: number;
    }>;
  };
  moduleProfits: Array<{
    module: LuckyDrawModuleKey;
    revenueSatang: number;
    refundsSatang: number;
    netRevenueSatang: number;
    cogsSatang: number;
    profitSatang: number;
    cogsEstimated: boolean;
    missingCostQuantity: number;
  }>;
  pool: {
    eligibleOrderCount: number;
    anonymousEligibleOrders: number;
    refundedExcludedOrders: number;
    totalTickets: number;
    customerCount: number;
    sample: Array<{
      orderId: string;
      customerName: string | null;
      customerPhone: string | null;
      lineKind: LuckyDrawModuleKey;
      spendSatang: number;
      tickets: number;
    }>;
  };
}
