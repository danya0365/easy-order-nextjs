import { test } from "node:test";
import assert from "node:assert/strict";

import {
  bangkokDateTimeToUtc,
  dueMonthlyPeriods,
  manualPeriod,
  monthKeyOfDate,
  monthWindow,
  monthlyScheduledFor,
  nextMonthlyScheduledFor,
  nextMonthKey,
} from "./lucky-draw-period";
import {
  clampBudgetSatang,
  computeLuckyDrawModuleProfit,
  DEFAULT_ESTIMATED_COST_PERCENT,
  isLuckyDrawOverBudget,
  luckyDrawPrizeTotalSatang,
  recommendLuckyDrawBudget,
} from "./lucky-draw-budget";
import {
  buildLuckyDrawPool,
  maskedCustomerName,
  maskLuckyDrawPhone,
  type EligibilityOrderLike,
} from "./lucky-draw-eligibility";
import {
  weightedDrawWithoutReplacement,
  type WeightedDrawItem,
} from "./lucky-draw-draw";
import { isLuckyDrawEffective } from "./lucky-draw-gates";
import type { LuckyDrawBudgetConfig, LuckyDrawEligibilityConfig, Shop } from "../entities";

// ---------- period ----------

test("period: bangkok month window + month keys", () => {
  assert.equal(monthKeyOfDate(new Date("2026-11-30T16:59:59Z")), "2026-11");
  // 17:00Z = next day 00:00 Bangkok → December.
  assert.equal(monthKeyOfDate(new Date("2026-11-30T17:00:00Z")), "2026-12");
  assert.equal(nextMonthKey("2026-12"), "2027-01");
  const w = monthWindow("2026-11");
  assert.equal(w.start.toISOString(), "2026-10-31T17:00:00.000Z");
  assert.equal(w.end.toISOString(), "2026-11-30T17:00:00.000Z");
});

test("period: monthly schedule converts Bangkok wall time to UTC and clamps day", () => {
  assert.equal(
    bangkokDateTimeToUtc("2026-12-01", "09:30").toISOString(),
    "2026-12-01T02:30:00.000Z",
  );
  assert.equal(
    monthlyScheduledFor("2026-11", { dayOfMonth: 1, time: "09:00" }),
    "2026-12-01T02:00:00.000Z",
  );
  // Feb has 28 days (2027) — day 31 clamps.
  assert.equal(
    monthlyScheduledFor("2027-01", { dayOfMonth: 31, time: "08:00" }),
    "2027-02-28T01:00:00.000Z",
  );
});

test("period: dueMonthlyPeriods catches up only after scheduled instant", () => {
  const campaign = {
    startsAt: "2026-10-31T17:00:00.000Z", // 2026-11-01 Bangkok
    endsAt: "2027-02-01T00:00:00.000Z",
    scheduleType: "monthly" as const,
    scheduleConfig: { dayOfMonth: 1, time: "09:00" },
  };
  const before = dueMonthlyPeriods(campaign, new Date("2026-11-30T00:00:00Z"));
  assert.equal(before.length, 0);
  const atDue = dueMonthlyPeriods(campaign, new Date("2026-12-01T02:00:00Z"));
  assert.deepEqual(atDue.map((p) => p.periodKey), ["2026-11"]);
  assert.equal(atDue[0].periodStart, "2026-10-31T17:00:00.000Z");
  assert.equal(atDue[0].periodEnd, "2026-11-30T17:00:00.000Z");
  assert.equal(atDue[0].scheduledFor, "2026-12-01T02:00:00.000Z");

  // Existing keys are skipped; later months catch up.
  const later = dueMonthlyPeriods(
    campaign,
    new Date("2027-01-02T00:00:00Z"),
    new Set(["2026-11"]),
  );
  assert.deepEqual(later.map((p) => p.periodKey), ["2026-12"]);
});

test("period: manual period clamps to now and validates", () => {
  const campaign = {
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2026-12-31T00:00:00.000Z",
  };
  const p = manualPeriod(campaign, new Date("2026-12-10T00:00:00Z"));
  assert.equal(p.periodKey, "manual");
  assert.equal(p.periodEnd, "2026-12-10T00:00:00.000Z");
  const ended = manualPeriod(campaign, new Date("2027-01-05T00:00:00Z"));
  assert.equal(ended.periodEnd, "2026-12-31T00:00:00.000Z");
  assert.throws(() => manualPeriod(campaign, new Date("2026-11-01T00:00:00Z")));
});

test("period: nextMonthlyScheduledFor finds next occurrence", () => {
  const next = nextMonthlyScheduledFor(
    { scheduleType: "monthly", scheduleConfig: { dayOfMonth: 5, time: "10:00" } },
    new Date("2026-12-01T00:00:00Z"),
  );
  assert.equal(next, "2026-12-05T03:00:00.000Z");
  const after = nextMonthlyScheduledFor(
    { scheduleType: "monthly", scheduleConfig: { dayOfMonth: 5, time: "10:00" } },
    new Date("2026-12-06T00:00:00Z"),
  );
  assert.equal(after, "2027-01-05T03:00:00.000Z");
  assert.equal(
    nextMonthlyScheduledFor(
      { scheduleType: "manual", scheduleConfig: {} },
      new Date(),
    ),
    null,
  );
});

// ---------- budget ----------

const baseBudget: LuckyDrawBudgetConfig = {
  mode: "combined",
  modules: ["menu", "product"],
  ratioPercent: 10,
  minSatang: 10_000,
  maxSatang: 200_000,
};

function profit(module: "menu" | "product" | "print" | "rental", p: number) {
  return {
    module,
    revenueSatang: p,
    refundsSatang: 0,
    netRevenueSatang: p,
    cogsSatang: 0,
    cogsEstimated: false,
    profitSatang: p,
    missingCostQuantity: 0,
  };
}

test("budget: combined mode clamps floor(profit*ratio%) into min/max", () => {
  const rec = recommendLuckyDrawBudget(baseBudget, [
    profit("menu", 100_000),
    profit("product", 50_000),
  ]);
  assert.equal(rec.recommendedBudgetSatang, 15_000);
  const low = recommendLuckyDrawBudget(
    { ...baseBudget, minSatang: 50_000 },
    [profit("menu", 100_000), profit("product", 50_000)],
  );
  assert.equal(low.recommendedBudgetSatang, 50_000);
  const high = recommendLuckyDrawBudget(
    { ...baseBudget, maxSatang: 12_000 },
    [profit("menu", 1_000_000)],
  );
  assert.equal(high.recommendedBudgetSatang, 12_000);
  // maxSatang = 0 means unlimited — must not clamp the budget to zero.
  const unlimited = recommendLuckyDrawBudget(
    { ...baseBudget, minSatang: 0, maxSatang: 0 },
    [profit("menu", 100_000), profit("product", 50_000)],
  );
  assert.equal(unlimited.recommendedBudgetSatang, 15_000);
});

test("budget: per_module applies ratio and cap per module then sums", () => {
  const rec = recommendLuckyDrawBudget(
    {
      mode: "per_module",
      modules: ["menu", "product"],
      ratioPercent: 10,
      moduleRatios: { product: 20 },
      minSatang: 0,
      maxSatang: 15_000,
    },
    [profit("menu", 100_000), profit("product", 100_000)],
  );
  // menu: 10% = 10,000 (<=cap); product: 20% = 20,000 → capped 15,000.
  assert.equal(rec.moduleRows[0].budgetSatang, 10_000);
  assert.equal(rec.moduleRows[1].budgetSatang, 15_000);
  assert.equal(rec.recommendedBudgetSatang, 25_000);
});

test("budget: print/rental use estimated cost % and refunds reduce profit", () => {
  const p = computeLuckyDrawModuleProfit(
    {
      module: "rental",
      revenueSatang: 100_000,
      refundsSatang: 20_000,
      knownCogsSatang: 0,
    },
    { estimatedCostPercents: { rental: 40 } },
  );
  assert.equal(p.netRevenueSatang, 80_000);
  assert.equal(p.cogsSatang, 32_000);
  assert.equal(p.profitSatang, 48_000);
  assert.equal(p.cogsEstimated, true);

  const def = computeLuckyDrawModuleProfit(
    { module: "print", revenueSatang: 100_000, refundsSatang: 0, knownCogsSatang: 0 },
    {},
  );
  assert.equal(def.cogsSatang, (100_000 * DEFAULT_ESTIMATED_COST_PERCENT) / 100);

  const prod = computeLuckyDrawModuleProfit(
    {
      module: "product",
      revenueSatang: 50_000,
      refundsSatang: 0,
      knownCogsSatang: 20_000,
      missingCostQuantity: 2,
    },
    {},
  );
  assert.equal(prod.profitSatang, 30_000);
  assert.equal(prod.cogsEstimated, false);
  assert.equal(prod.missingCostQuantity, 2);
});

test("budget: prize total, clamp and over-budget check", () => {
  assert.equal(
    luckyDrawPrizeTotalSatang([
      { valueSatang: 5_000, quantity: 2 },
      { valueSatang: 1_000, quantity: 3 },
    ]),
    13_000,
  );
  assert.equal(clampBudgetSatang(0, 1_000, 5_000), 0);
  assert.equal(clampBudgetSatang(3_000, 1_000, 5_000), 3_000);
  // maxSatang = 0 means unlimited (no upper cap), not a zero budget.
  assert.equal(clampBudgetSatang(12_000, 1_000, 0), 12_000);
  assert.equal(clampBudgetSatang(500, 1_000, 0), 1_000);
  assert.equal(isLuckyDrawOverBudget(13_000, 13_000), false);
  assert.equal(isLuckyDrawOverBudget(13_001, 13_000), true);
});

// ---------- eligibility ----------

const eligConfig: LuckyDrawEligibilityConfig = {
  modules: ["menu", "product"],
  ticketBasis: "per_order",
  stepSatang: 10_000,
  maxTicketsPerCustomer: 2,
};

function order(
  id: string,
  extra: Partial<EligibilityOrderLike> & { lines?: Array<[string, number]> } = {},
): EligibilityOrderLike {
  const { lines, ...rest } = extra;
  return {
    id,
    customerId: null,
    customerPhone: null,
    customerName: null,
    status: "completed",
    paymentStatus: "paid",
    createdAt: "2026-12-01T01:00:00.000Z",
    items: (lines ?? [["menu", 10_000]]).map(([lineKind, lineTotalSatang]) => ({
      lineKind,
      lineTotalSatang,
    })),
    ...rest,
  };
}

test("eligibility: mixed bill counts only selected modules, per_order ticket, phone identity", () => {
  const pool = buildLuckyDrawPool(
    [
      order("o1", {
        customerPhone: "081-234-5678",
        customerName: "สมชาย",
        lines: [
          ["menu", 20_000],
          ["print", 50_000],
        ],
      }),
      order("o2", {
        customerId: "c1",
        lines: [["print", 50_000]],
      }),
      order("o3", { lines: [["menu", 20_000]] }), // anonymous
      order("o4", {
        customerPhone: "0899999999",
        paymentStatus: "unpaid",
      }),
    ],
    { ...eligConfig, modules: ["menu", "product"] },
  );
  assert.equal(pool.entries.length, 1);
  assert.equal(pool.entries[0].orderId, "o1");
  assert.equal(pool.entries[0].spendSatang, 20_000);
  assert.equal(pool.entries[0].tickets, 1);
  assert.equal(pool.entries[0].customerPhone, "0812345678");
  assert.equal(pool.anonymousEligibleOrders, 1);
  assert.equal(pool.eligibleOrderCount, 1);
});

test("eligibility: per_spend floor, per-customer cap oldest-first, refund excluded", () => {
  const pool = buildLuckyDrawPool(
    [
      order("o1", {
        customerId: "c1",
        customerPhone: "0811111111",
        createdAt: "2026-12-01T01:00:00Z",
        lines: [["menu", 35_000]],
      }),
      order("o2", {
        customerId: "c1",
        customerPhone: "0811111111",
        createdAt: "2026-12-01T02:00:00Z",
        lines: [["menu", 50_000]],
      }),
      order("o3", {
        customerPhone: "0822222222",
        lines: [["menu", 20_000]],
      }),
    ],
    { ...eligConfig, ticketBasis: "per_spend", stepSatang: 10_000, maxTicketsPerCustomer: 4 },
    new Set(["o3"]),
  );
  // o1: floor(35k/10k)=3 tickets; o2 raw 5 but cap 4 → 1 more ticket.
  assert.equal(pool.entries.length, 2);
  assert.equal(pool.entries[0].tickets, 3);
  assert.equal(pool.entries[1].tickets, 1);
  assert.equal(pool.totalTickets, 4);
  assert.equal(pool.refundedExcludedOrders, 1);
  assert.equal(pool.customerCount, 1);
});

test("eligibility: phone identity merges customerId and phone entries", () => {
  const pool = buildLuckyDrawPool(
    [
      order("o1", { customerPhone: "0812345678", createdAt: "2026-12-01T01:00:00Z" }),
      order("o2", { customerId: "c1", customerPhone: "081-234-5678", createdAt: "2026-12-01T02:00:00Z" }),
    ],
    { ...eligConfig, maxTicketsPerCustomer: 1 },
  );
  assert.equal(pool.entries.length, 1);
  assert.equal(pool.customerCount, 1);
});

test("eligibility: masking helpers", () => {
  assert.equal(maskLuckyDrawPhone("0812345678"), "08x-xxx-78");
  assert.equal(maskLuckyDrawPhone(null), "xxx");
  assert.equal(maskedCustomerName("  สมชาย   ใจดี "), "สมชาย ใจดี");
  assert.equal(maskedCustomerName(null), "ลูกค้า");
});

// ---------- weighted draw ----------

type Sample = WeightedDrawItem & { name: string };

test("draw: weighted without replacement is deterministic with injected RNG", () => {
  const items: Sample[] = [
    { key: "a", weight: 1, name: "A" },
    { key: "a", weight: 2, name: "A2" }, // aggregated → weight 3
    { key: "b", weight: 1, name: "B" },
    { key: "c", weight: 2, name: "C" },
  ];
  // total 6; r=0 picks a (weight 3) then total 3; r=2 picks c.
  const picks = weightedDrawWithoutReplacement(items, 2, (max) => {
    assert.ok(max > 0);
    return max === 6 ? 0 : 2;
  });
  assert.deepEqual(picks.map((p) => p.key), ["a", "c"]);
  assert.equal(picks[0].weightAtDraw, 3);
});

test("draw: no duplicate customer wins and fewer prizes than customers", () => {
  const items: Sample[] = [
    { key: "a", weight: 5, name: "A" },
    { key: "b", weight: 1, name: "B" },
  ];
  const picks = weightedDrawWithoutReplacement(items, 5, (max) => max - 1);
  assert.equal(picks.length, 2);
  assert.equal(new Set(picks.map((p) => p.key)).size, 2);
  assert.deepEqual(
    weightedDrawWithoutReplacement([], 3, () => 0),
    [],
  );
  assert.deepEqual(
    weightedDrawWithoutReplacement(items, 0, () => 0),
    [],
  );
});

test("draw: rejects out-of-range RNG", () => {
  const items: Sample[] = [{ key: "a", weight: 1, name: "A" }];
  assert.throws(() =>
    weightedDrawWithoutReplacement(items, 1, () => 1),
  );
});

// ---------- gates ----------

test("gates: lucky draw requires admin allowed AND shop enabled", () => {
  const shop = {
    luckyDrawAllowedByAdmin: true,
    luckyDrawEnabled: false,
  } as Shop;
  assert.equal(isLuckyDrawEffective(shop), false);
  assert.equal(
    isLuckyDrawEffective({ ...shop, luckyDrawEnabled: true }),
    true,
  );
  assert.equal(
    isLuckyDrawEffective({
      ...shop,
      luckyDrawAllowedByAdmin: false,
      luckyDrawEnabled: true,
    }),
    false,
  );
});
