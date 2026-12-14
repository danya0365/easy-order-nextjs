import { test } from "node:test";
import assert from "node:assert/strict";

import { activeBonusPoints, type MenuItemBonusFields } from "./menu-item-bonus";

const base: MenuItemBonusFields = {
  bonusPointsEnabled: true,
  bonusPoints: 5,
  bonusStartsAt: null,
  bonusEndsAt: null,
};

const NOW = new Date("2026-12-10T12:00:00.000Z");

test("off toggle or non-positive value awards nothing", () => {
  assert.equal(activeBonusPoints({ ...base, bonusPointsEnabled: false }, NOW), 0);
  assert.equal(activeBonusPoints({ ...base, bonusPoints: 0 }, NOW), 0);
  assert.equal(activeBonusPoints({ ...base, bonusPoints: -3 }, NOW), 0);
  assert.equal(activeBonusPoints({ ...base, bonusPoints: Number.NaN }, NOW), 0);
});

test("open-ended window awards the full bonus", () => {
  assert.equal(activeBonusPoints(base, NOW), 5);
});

test("start is inclusive and end is inclusive", () => {
  const at = NOW.toISOString();
  assert.equal(
    activeBonusPoints({ ...base, bonusStartsAt: at }, NOW),
    5,
  );
  assert.equal(activeBonusPoints({ ...base, bonusEndsAt: at }, NOW), 5);
});

test("outside the window awards nothing", () => {
  assert.equal(
    activeBonusPoints(
      { ...base, bonusStartsAt: "2026-12-11T00:00:00.000Z" },
      NOW,
    ),
    0,
  );
  assert.equal(
    activeBonusPoints(
      { ...base, bonusEndsAt: "2026-12-09T00:00:00.000Z" },
      NOW,
    ),
    0,
  );
});

test("invalid date strings are treated as unbounded", () => {
  assert.equal(
    activeBonusPoints(
      { ...base, bonusStartsAt: "not-a-date", bonusEndsAt: "also-bad" },
      NOW,
    ),
    5,
  );
});

test("fractional points are floored", () => {
  assert.equal(activeBonusPoints({ ...base, bonusPoints: 4.9 }, NOW), 4);
});
