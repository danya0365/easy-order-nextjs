import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeRentalResourceRule,
  quoteRentalCharge,
  RENTAL_MAX_RATE_SATANG,
  rentalDurationMinutes,
  roundUpToBlock,
  type RentalChargeInput,
} from "./rental-billing";

const START = "2026-12-22T10:00:00.000Z";

function at(minutes: number): string {
  return new Date(Date.parse(START) + minutes * 60_000).toISOString();
}

const RULE: Omit<RentalChargeInput, "startedAt" | "endedAt"> = {
  hourlyRateSatang: 10_000, // ฿100 / hour
  overtimeRateSatang: null,
  billingUnitMinutes: 60,
  minimumMinutes: 60,
  graceMinutes: 0,
  plannedEndAt: null,
};

test("one full hour at the hourly rate", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(60),
  });
  assert.equal(q.durationMinutes, 60);
  assert.equal(q.regularMinutes, 60);
  assert.equal(q.overtimeMinutes, 0);
  assert.equal(q.regularChargeSatang, 10_000);
  assert.equal(q.totalSatang, 10_000);
  assert.equal(q.minimumApplied, false);
});

test("partial minutes round up and bill in whole blocks", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(61),
    billingUnitMinutes: 30,
  });
  // 61 → 90 minutes (3 × 30-min blocks) → 1.5 hours → ฿150
  assert.equal(q.durationMinutes, 61);
  assert.equal(q.regularMinutes, 90);
  assert.equal(q.regularChargeSatang, 15_000);
});

test("the minimum duration is charged even for a very short session", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(10),
  });
  assert.equal(q.durationMinutes, 10);
  assert.equal(q.regularMinutes, 60);
  assert.equal(q.totalSatang, 10_000);
  assert.equal(q.minimumApplied, true);
});

test("grace only forgives the excess over a block, never the minimum", () => {
  const within = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(65),
    graceMinutes: 5,
  });
  assert.equal(within.graceMinutesApplied, 5);
  assert.equal(within.regularMinutes, 60);
  assert.equal(within.totalSatang, 10_000);

  const over = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(66),
    graceMinutes: 5,
  });
  assert.equal(over.graceMinutesApplied, 5);
  assert.equal(over.regularMinutes, 120);
  assert.equal(over.totalSatang, 20_000);

  const short = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(5),
    graceMinutes: 10,
  });
  assert.equal(short.graceMinutesApplied, 5);
  assert.equal(short.regularMinutes, 60);
  assert.equal(short.totalSatang, 10_000);
});

test("time past the planned end is billed at the overtime rate", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(90),
    plannedEndAt: at(60),
    overtimeRateSatang: 15_000, // ฿150 / hour
  });
  assert.equal(q.plannedMinutes, 60);
  assert.equal(q.regularMinutes, 60);
  assert.equal(q.overtimeMinutes, 60);
  assert.equal(q.regularChargeSatang, 10_000);
  assert.equal(q.overtimeChargeSatang, 15_000);
  assert.equal(q.totalSatang, 25_000);
});

test("overtime falls back to the normal rate when no overtime rate is set", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(90),
    plannedEndAt: at(60),
  });
  assert.equal(q.overtimeRateSatangPerHour, 10_000);
  assert.equal(q.overtimeChargeSatang, 10_000);
  assert.equal(q.totalSatang, 20_000);
});

test("without a planned end no time is treated as overtime", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(90),
    overtimeRateSatang: 99_000,
  });
  assert.equal(q.plannedMinutes, null);
  assert.equal(q.overtimeMinutes, 0);
  assert.equal(q.regularMinutes, 120);
  assert.equal(q.totalSatang, 20_000);
});

test("block rounding applies to regular and overtime segments separately", () => {
  const q = quoteRentalCharge({
    ...RULE,
    startedAt: START,
    endedAt: at(120),
    plannedEndAt: at(90),
    overtimeRateSatang: 20_000,
  });
  // regular 90 → 120 min = ฿200; overtime 30 → 60 min = ฿200
  assert.equal(q.regularMinutes, 120);
  assert.equal(q.overtimeMinutes, 60);
  assert.equal(q.totalSatang, 40_000);
});

test("invalid times are rejected", () => {
  assert.throws(
    () =>
      quoteRentalCharge({
        ...RULE,
        startedAt: at(60),
        endedAt: at(10),
      }),
    /เวลาสิ้นสุด/,
  );
  assert.throws(
    () =>
      quoteRentalCharge({
        ...RULE,
        startedAt: "not-a-date",
        endedAt: at(10),
      }),
    /เวลาเริ่ม/,
  );
  assert.equal(rentalDurationMinutes(START, at(1)), 1);
  assert.equal(roundUpToBlock(0, 30), 0);
  assert.equal(roundUpToBlock(31, 30), 60);
});

test("resource rules are validated and normalized", () => {
  assert.deepEqual(
    normalizeRentalResourceRule({
      hourlyRateSatang: 12_000,
      overtimeRateSatang: 18_000,
      billingUnitMinutes: 30,
      minimumMinutes: 60,
      graceMinutes: 5,
    }),
    {
      hourlyRateSatang: 12_000,
      overtimeRateSatang: 18_000,
      billingUnitMinutes: 30,
      minimumMinutes: 60,
      graceMinutes: 5,
    },
  );
  assert.deepEqual(
    normalizeRentalResourceRule({ hourlyRateSatang: 0 }),
    {
      hourlyRateSatang: 0,
      overtimeRateSatang: null,
      billingUnitMinutes: 60,
      minimumMinutes: 60,
      graceMinutes: 0,
    },
  );
  assert.throws(() => normalizeRentalResourceRule({ hourlyRateSatang: -1 }));
  assert.throws(() =>
    normalizeRentalResourceRule({
      hourlyRateSatang: RENTAL_MAX_RATE_SATANG + 1,
    }),
  );
  assert.throws(() =>
    normalizeRentalResourceRule({
      hourlyRateSatang: 100,
      billingUnitMinutes: 0,
    }),
  );
  assert.throws(() =>
    normalizeRentalResourceRule({
      hourlyRateSatang: 100,
      minimumMinutes: -1,
    }),
  );
  assert.throws(() =>
    normalizeRentalResourceRule({
      hourlyRateSatang: 100,
      overtimeRateSatang: 1.5,
    }),
  );
});
