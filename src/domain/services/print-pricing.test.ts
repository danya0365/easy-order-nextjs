import { test } from "node:test";
import assert from "node:assert/strict";

import {
  assertValidPrintPricing,
  calculatePrintPrice,
  DEFAULT_PRINT_PRICING,
  PRINT_MAX_PAGES,
  sanitizePageCount,
  type PrintPricingRuleLike,
} from "./print-pricing";

const RULE: PrintPricingRuleLike = {
  bwPriceSatangPerPage: 100,
  colorPriceSatangPerPage: 500,
  a3SurchargeSatang: 200,
  a5SurchargeSatang: 0,
  letterSurchargeSatang: 50,
  doubleSidedDiscountPercent: 10,
  minimumChargeSatang: 500,
};

test("single-sided price = pages × copies × rate", () => {
  const q = calculatePrintPrice(
    {
      pageCount: 10,
      copies: 2,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
    },
    RULE,
  );
  assert.equal(q.billableUnits, 20);
  assert.equal(q.baseSatang, 2000);
  assert.equal(q.paperSurchargeSatang, 0);
  assert.equal(q.doubleSidedDiscountSatang, 0);
  assert.equal(q.totalSatang, 2000);
  assert.equal(q.minimumApplied, false);
});

test("double-sided bills ceil(pages × copies / 2) + discount + paper surcharge", () => {
  const q = calculatePrintPrice(
    {
      pageCount: 5,
      copies: 3,
      colorMode: "bw",
      paperSize: "A3",
      sided: "double",
    },
    RULE,
  );
  // 15 pages → 8 billable units; base 800; paper 8×200=1600; discount 10% of 800 = 80
  assert.equal(q.billableUnits, 8);
  assert.equal(q.baseSatang, 800);
  assert.equal(q.paperSurchargeSatang, 1600);
  assert.equal(q.doubleSidedDiscountSatang, 80);
  assert.equal(q.subtotalSatang, 2320);
  assert.equal(q.totalSatang, 2320);
});

test("color rate + letter surcharge are applied", () => {
  const q = calculatePrintPrice(
    {
      pageCount: 2,
      copies: 1,
      colorMode: "color",
      paperSize: "letter",
      sided: "single",
    },
    RULE,
  );
  assert.equal(q.ratePerPageSatang, 500);
  assert.equal(q.baseSatang, 1000);
  assert.equal(q.paperSurchargeSatang, 100);
  assert.equal(q.totalSatang, 1100);
});

test("minimum charge applies after discount and is skipped when pages unknown", () => {
  const small = calculatePrintPrice(
    {
      pageCount: 1,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
    },
    RULE,
  );
  assert.equal(small.subtotalSatang, 100);
  assert.equal(small.minimumApplied, true);
  assert.equal(small.totalSatang, 500);

  const unknown = calculatePrintPrice(
    {
      pageCount: 0,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
    },
    RULE,
  );
  assert.equal(unknown.billableUnits, 0);
  assert.equal(unknown.totalSatang, 0);
  assert.equal(unknown.minimumApplied, false);
});

test("page count and copies are sanitized", () => {
  assert.equal(sanitizePageCount(-3), 0);
  assert.equal(sanitizePageCount(12.9), 12);
  assert.equal(sanitizePageCount(Number.NaN), 0);
  assert.equal(sanitizePageCount(PRINT_MAX_PAGES + 100), PRINT_MAX_PAGES);

  const q = calculatePrintPrice(
    {
      pageCount: 1,
      copies: 5000,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
    },
    RULE,
  );
  assert.equal(q.copies, 999);
});

test("default pricing is valid and uses 1฿/5฿ rates", () => {
  assert.doesNotThrow(() => assertValidPrintPricing(DEFAULT_PRINT_PRICING));
  assert.equal(DEFAULT_PRINT_PRICING.bwPriceSatangPerPage, 100);
  assert.equal(DEFAULT_PRINT_PRICING.colorPriceSatangPerPage, 500);
});

test("pricing validation rejects bad values", () => {
  assert.throws(() => assertValidPrintPricing({ ...RULE, bwPriceSatangPerPage: -1 }));
  assert.throws(() =>
    assertValidPrintPricing({ ...RULE, colorPriceSatangPerPage: 1.5 }),
  );
  assert.throws(() =>
    assertValidPrintPricing({ ...RULE, doubleSidedDiscountPercent: 101 }),
  );
  assert.throws(() =>
    assertValidPrintPricing({ ...RULE, minimumChargeSatang: Number.NaN }),
  );
  assert.throws(() =>
    assertValidPrintPricing({ ...RULE, a3SurchargeSatang: 100_001 }),
  );
});
