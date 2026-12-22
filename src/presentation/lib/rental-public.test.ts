import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PUBLIC_SLOT_TIMES,
  estimateRentalChargeSatang,
  findFirstFreeSlot,
  formatPublicRentalDate,
  isPublicRentalDate,
  isSlotFreeForResource,
  publicSlotWindow,
  resolvePublicRentalDate,
  type PublicRentalDay,
} from "./rental-public";

test("public rental date must be today through today + 30 days", () => {
  const today = "2026-12-22";
  const maxDate = "2027-01-21";
  assert.equal(isPublicRentalDate("2026-12-22", today, maxDate), true);
  assert.equal(isPublicRentalDate("2026-12-23", today, maxDate), true);
  assert.equal(isPublicRentalDate("2027-01-21", today, maxDate), true);
  assert.equal(isPublicRentalDate("2026-12-21", today, maxDate), false);
  assert.equal(isPublicRentalDate("2027-01-22", today, maxDate), false);
  assert.equal(isPublicRentalDate("22-12-2026", today, maxDate), false);
  assert.equal(resolvePublicRentalDate(null, today, maxDate), today);
  assert.equal(resolvePublicRentalDate("2027-01-01", today, maxDate), "2027-01-01");
  assert.equal(resolvePublicRentalDate("2030-01-01", today, maxDate), today);
});

test("slot grid covers the whole day in 30-minute steps", () => {
  assert.equal(PUBLIC_SLOT_TIMES.length, 48);
  assert.equal(PUBLIC_SLOT_TIMES[0], "00:00");
  assert.equal(PUBLIC_SLOT_TIMES[1], "00:30");
  assert.equal(PUBLIC_SLOT_TIMES[PUBLIC_SLOT_TIMES.length - 1], "23:30");
});

test("publicSlotWindow converts Bangkok wall time to UTC instants", () => {
  const w = publicSlotWindow("2026-12-23", "14:00", 90);
  assert.ok(w);
  assert.equal(w.startsAt, "2026-12-23T07:00:00.000Z");
  assert.equal(w.endsAt, "2026-12-23T08:30:00.000Z");
  assert.equal(publicSlotWindow("2026-12-23", "bad", 60), null);
});

test("isSlotFreeForResource rejects past and overlapping windows but allows adjacent", () => {
  const nowMs = Date.parse("2026-12-23T06:00:00.000Z"); // 13:00 Bangkok
  const busy = [
    {
      startsAt: "2026-12-23T07:00:00.000Z", // 14:00–15:00 Bangkok
      endsAt: "2026-12-23T08:00:00.000Z",
      kind: "booking" as const,
    },
  ];
  const resource = { busy };
  // 14:00–15:00 overlaps.
  assert.equal(
    isSlotFreeForResource(
      resource,
      publicSlotWindow("2026-12-23", "14:00", 60)!,
      nowMs,
    ),
    false,
  );
  // 13:30–14:30 overlaps at 14:00.
  assert.equal(
    isSlotFreeForResource(
      resource,
      publicSlotWindow("2026-12-23", "13:30", 60)!,
      nowMs,
    ),
    false,
  );
  // 15:00–16:00 is adjacent (half-open) → free.
  assert.equal(
    isSlotFreeForResource(
      resource,
      publicSlotWindow("2026-12-23", "15:00", 60)!,
      nowMs,
    ),
    true,
  );
  // 12:30 (before now) is not bookable.
  assert.equal(
    isSlotFreeForResource(
      resource,
      publicSlotWindow("2026-12-23", "12:30", 30)!,
      nowMs,
    ),
    false,
  );
});

test("findFirstFreeSlot prefers 10:00 and falls back to the earliest free slot", () => {
  const day: PublicRentalDay = {
    date: "2026-12-23",
    resources: [
      {
        id: "r1",
        name: "PS5",
        hourlyRateSatang: 10_000,
        minimumMinutes: 60,
        billingUnitMinutes: 60,
        busy: [
          {
            startsAt: "2026-12-23T03:00:00.000Z", // 10:00–11:00 Bangkok
            endsAt: "2026-12-23T04:00:00.000Z",
            kind: "booking",
          },
        ],
      },
    ],
  };
  const nowMs = Date.parse("2026-12-22T17:00:00.000Z");
  assert.equal(findFirstFreeSlot(day, "r1", 60, nowMs), "11:00");

  const busyMorning: PublicRentalDay = {
    ...day,
    resources: [{ ...day.resources[0], busy: [
      {
        startsAt: "2026-12-22T17:00:00.000Z", // 00:00 Bangkok
        endsAt: "2026-12-23T03:00:00.000Z", // 10:00 Bangkok
        kind: "session",
      },
    ] }],
  };
  assert.equal(findFirstFreeSlot(busyMorning, "r1", 60, nowMs), "10:00");

  const fullDay: PublicRentalDay = {
    ...day,
    resources: [{ ...day.resources[0], busy: [
      {
        startsAt: "2026-12-22T17:00:00.000Z",
        endsAt: "2026-12-23T17:00:00.000Z",
        kind: "booking",
      },
    ] }],
  };
  assert.equal(findFirstFreeSlot(fullDay, "r1", 60, nowMs), null);
  assert.equal(findFirstFreeSlot(day, "missing", 60, nowMs), null);
});

test("estimateRentalChargeSatang rounds up blocks and applies minimum", () => {
  const rule = {
    hourlyRateSatang: 10_000,
    minimumMinutes: 60,
    billingUnitMinutes: 60,
  };
  assert.equal(estimateRentalChargeSatang(rule, 30), 10_000);
  assert.equal(estimateRentalChargeSatang(rule, 60), 10_000);
  assert.equal(estimateRentalChargeSatang(rule, 61), 20_000);
  assert.equal(estimateRentalChargeSatang(rule, 120), 20_000);
  assert.equal(
    estimateRentalChargeSatang({ ...rule, billingUnitMinutes: 30 }, 90),
    15_000,
  );
  assert.equal(
    estimateRentalChargeSatang({ ...rule, hourlyRateSatang: 0 }, 60),
    0,
  );
});

test("formatPublicRentalDate renders a Bangkok day in Thai format", () => {
  assert.match(formatPublicRentalDate("2026-12-23"), /^23 ธ\.ค\. 2569$/);
});
