import type {
  LuckyDrawBudgetConfig,
  LuckyDrawModule,
} from "../entities";

/** Default estimated COGS % for modules without real cost snapshots. */
export const DEFAULT_ESTIMATED_COST_PERCENT = 30;

/** Modules whose COGS has no real cost snapshot yet (print/rental). */
export const ESTIMATED_COST_MODULES: readonly LuckyDrawModule[] = [
  "print",
  "rental",
];

export interface ModuleProfitInput {
  module: LuckyDrawModule;
  /** Line revenue (satang) of paid, non-cancelled orders in the period. */
  revenueSatang: number;
  /** Refunds allocated conservatively to this module (satang). */
  refundsSatang: number;
  /** Known COGS from cost snapshots (menu/product only). */
  knownCogsSatang: number;
  missingCostQuantity?: number;
}

export interface LuckyDrawModuleProfit {
  module: LuckyDrawModule;
  revenueSatang: number;
  refundsSatang: number;
  netRevenueSatang: number;
  cogsSatang: number;
  cogsEstimated: boolean;
  profitSatang: number;
  missingCostQuantity: number;
}

export interface LuckyDrawBudgetModuleRow {
  module: LuckyDrawModule;
  profitSatang: number;
  ratioPercent: number;
  rawBudgetSatang: number;
  budgetSatang: number;
}

export interface LuckyDrawBudgetRecommendation {
  mode: LuckyDrawBudgetConfig["mode"];
  moduleRows: LuckyDrawBudgetModuleRow[];
  recommendedBudgetSatang: number;
}

export const LUCKY_DRAW_MAX_PRIZE_UNITS = 100;
export const LUCKY_DRAW_MAX_PRIZES = 30;

/** Compute one module's profit (satang), applying estimated cost where needed. */
export function computeLuckyDrawModuleProfit(
  input: ModuleProfitInput,
  budgetConfig: Pick<LuckyDrawBudgetConfig, "estimatedCostPercents">,
): LuckyDrawModuleProfit {
  const revenue = Math.max(0, Math.trunc(input.revenueSatang));
  const refunds = Math.min(revenue, Math.max(0, Math.trunc(input.refundsSatang)));
  const netRevenue = Math.max(0, revenue - refunds);
  const missingCostQuantity = Math.max(0, Math.trunc(input.missingCostQuantity ?? 0));

  if (ESTIMATED_COST_MODULES.includes(input.module)) {
    const rawPct = budgetConfig.estimatedCostPercents?.[input.module];
    const pct =
      typeof rawPct === "number" && Number.isFinite(rawPct)
        ? Math.min(100, Math.max(0, rawPct))
        : DEFAULT_ESTIMATED_COST_PERCENT;
    const cogs = Math.floor((netRevenue * pct) / 100);
    return {
      module: input.module,
      revenueSatang: revenue,
      refundsSatang: refunds,
      netRevenueSatang: netRevenue,
      cogsSatang: cogs,
      cogsEstimated: true,
      profitSatang: netRevenue - cogs,
      missingCostQuantity,
    };
  }

  const cogs = Math.max(0, Math.trunc(input.knownCogsSatang));
  return {
    module: input.module,
    revenueSatang: revenue,
    refundsSatang: refunds,
    netRevenueSatang: netRevenue,
    cogsSatang: cogs,
    cogsEstimated: false,
    profitSatang: netRevenue - cogs,
    missingCostQuantity,
  };
}

export function clampBudgetSatang(
  rawSatang: number,
  minSatang: number,
  maxSatang: number,
): number {
  const raw = Math.trunc(rawSatang);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const min = Math.max(0, Math.trunc(minSatang));
  // maxSatang = 0 means "no upper cap" in the campaign form/config.
  const maxRaw = Math.trunc(maxSatang);
  const max = maxRaw > 0 ? Math.max(min, maxRaw) : Number.POSITIVE_INFINITY;
  return Math.min(max, Math.max(min, raw));
}

/** Recommended prize budget from module profits, per config mode. */
export function recommendLuckyDrawBudget(
  config: LuckyDrawBudgetConfig,
  moduleProfits: readonly LuckyDrawModuleProfit[],
): LuckyDrawBudgetRecommendation {
  const profitByModule = new Map(moduleProfits.map((p) => [p.module, p]));
  const selected = config.modules;
  const ratio = Number.isFinite(config.ratioPercent)
    ? Math.min(100, Math.max(0, config.ratioPercent))
    : 0;

  if (config.mode === "combined") {
    const totalProfit = selected.reduce(
      (sum, m) => sum + (profitByModule.get(m)?.profitSatang ?? 0),
      0,
    );
    const raw = totalProfit > 0 ? Math.floor((totalProfit * ratio) / 100) : 0;
    const budget = clampBudgetSatang(raw, config.minSatang, config.maxSatang);
    const moduleRows: LuckyDrawBudgetModuleRow[] = selected.map((m) => {
      const profit = profitByModule.get(m)?.profitSatang ?? 0;
      const modRatio = config.moduleRatios?.[m] ?? ratio;
      const rawMod = profit > 0 ? Math.floor((profit * modRatio) / 100) : 0;
      return {
        module: m,
        profitSatang: profit,
        ratioPercent: modRatio,
        rawBudgetSatang: rawMod,
        budgetSatang: rawMod,
      };
    });
    return {
      mode: "combined",
      moduleRows,
      recommendedBudgetSatang: budget,
    };
  }

  // per_module: each module gets its own ratio/min/max cap, then sum the caps.
  const moduleRows: LuckyDrawBudgetModuleRow[] = selected.map((m) => {
    const profit = profitByModule.get(m)?.profitSatang ?? 0;
    const modRatio = config.moduleRatios?.[m] ?? ratio;
    const safeRatio = Number.isFinite(modRatio)
      ? Math.min(100, Math.max(0, modRatio))
      : ratio;
    const raw = profit > 0 ? Math.floor((profit * safeRatio) / 100) : 0;
    return {
      module: m,
      profitSatang: profit,
      ratioPercent: safeRatio,
      rawBudgetSatang: raw,
      budgetSatang: clampBudgetSatang(raw, config.minSatang, config.maxSatang),
    };
  });
  return {
    mode: "per_module",
    moduleRows,
    recommendedBudgetSatang: moduleRows.reduce(
      (sum, r) => sum + r.budgetSatang,
      0,
    ),
  };
}

/** Total value of all prize units (valueSatang × quantity). */
export function luckyDrawPrizeTotalSatang(
  prizes: readonly { valueSatang: number; quantity: number }[],
): number {
  return prizes.reduce(
    (sum, p) =>
      sum +
      Math.max(0, Math.trunc(p.valueSatang)) *
        Math.max(0, Math.trunc(p.quantity)),
    0,
  );
}

export function isLuckyDrawOverBudget(
  prizeTotalSatang: number,
  recommendedBudgetSatang: number,
): boolean {
  return prizeTotalSatang > recommendedBudgetSatang;
}
