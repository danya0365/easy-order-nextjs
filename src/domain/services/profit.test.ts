import { test } from "node:test";
import assert from "node:assert/strict";

import {
  effectiveUnitCostSatang,
  inventoryValueSatang,
  profitMarginPercent,
} from "./profit";

test("effectiveUnitCostSatang prefers the sale-time snapshot", () => {
  assert.equal(effectiveUnitCostSatang(1200, 900), 1200);
});

test("effectiveUnitCostSatang falls back to current product cost", () => {
  assert.equal(effectiveUnitCostSatang(null, 900), 900);
  assert.equal(effectiveUnitCostSatang(undefined, 900), 900);
});

test("effectiveUnitCostSatang returns null when no cost is known", () => {
  assert.equal(effectiveUnitCostSatang(null, null), null);
  assert.equal(effectiveUnitCostSatang(undefined, undefined), null);
});

test("effectiveUnitCostSatang clamps negatives and truncates fractions", () => {
  assert.equal(effectiveUnitCostSatang(-50, null), 0);
  assert.equal(effectiveUnitCostSatang(12.9, null), 12);
});

test("inventoryValueSatang multiplies qty by cost and ignores negatives/missing", () => {
  assert.equal(inventoryValueSatang(10, 2500), 25_000);
  assert.equal(inventoryValueSatang(-3, 2500), 0);
  assert.equal(inventoryValueSatang(10, null), 0);
  assert.equal(inventoryValueSatang(10, -100), 0);
});

test("profitMarginPercent rounds to one decimal and handles zero revenue", () => {
  assert.equal(profitMarginPercent(4000, 10_000), 40);
  assert.equal(profitMarginPercent(1, 3), 33.3);
  assert.equal(profitMarginPercent(5000, 0), null);
  assert.equal(profitMarginPercent(-500, 10_000), -5);
});
