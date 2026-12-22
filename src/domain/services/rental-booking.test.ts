import { test } from "node:test";
import assert from "node:assert/strict";

import {
  RENTAL_BOOKING_MAX_ADVANCE_DAYS,
  RENTAL_BOOKING_MAX_MINUTES,
  RENTAL_BOOKING_MIN_MINUTES,
  canCustomerCancelBooking,
  effectiveSessionEnd,
  overlapsAnyBusy,
  rangesOverlap,
  validateBookingWindow,
} from "./rental-booking";

const NOW = new Date("2026-12-22T10:00:00.000Z");

test("rangesOverlap uses half-open intervals (adjacent slots do not overlap)", () => {
  assert.equal(rangesOverlap(0, 60, 60, 120), false);
  assert.equal(rangesOverlap(60, 120, 0, 60), false);
  assert.equal(rangesOverlap(0, 60, 59, 120), true);
  assert.equal(rangesOverlap(30, 40, 0, 60), true);
  assert.equal(rangesOverlap(0, 120, 30, 40), true);
});

test("validateBookingWindow accepts valid windows and computes endsAt", () => {
  const start = new Date(NOW.getTime() + 60 * 60_000).toISOString();
  const w = validateBookingWindow({
    startsAt: start,
    durationMinutes: 90,
    now: NOW,
  });
  assert.equal(w.startsAt, start);
  assert.equal(w.endsAt, new Date(Date.parse(start) + 90 * 60_000).toISOString());
  assert.equal(w.durationMinutes, 90);
});

test("validateBookingWindow rejects past, out-of-range duration, and too-far bookings", () => {
  const past = new Date(NOW.getTime() - 60_000).toISOString();
  assert.throws(
    () => validateBookingWindow({ startsAt: past, durationMinutes: 60, now: NOW }),
    /อนาคต/,
  );
  const future = new Date(NOW.getTime() + 60 * 60_000).toISOString();
  assert.throws(
    () =>
      validateBookingWindow({
        startsAt: future,
        durationMinutes: RENTAL_BOOKING_MIN_MINUTES - 1,
        now: NOW,
      }),
    /ระยะเวลา/,
  );
  assert.throws(
    () =>
      validateBookingWindow({
        startsAt: future,
        durationMinutes: RENTAL_BOOKING_MAX_MINUTES + 30,
        now: NOW,
      }),
    /ระยะเวลา/,
  );
  assert.throws(
    () => validateBookingWindow({ startsAt: future, durationMinutes: 60.5, now: NOW }),
    /ระยะเวลา/,
  );
  const tooFar = new Date(
    NOW.getTime() + (RENTAL_BOOKING_MAX_ADVANCE_DAYS + 1) * 24 * 60 * 60_000,
  ).toISOString();
  assert.throws(
    () => validateBookingWindow({ startsAt: tooFar, durationMinutes: 60, now: NOW }),
    /30 วัน/,
  );
  const exactLimit = new Date(
    NOW.getTime() + RENTAL_BOOKING_MAX_ADVANCE_DAYS * 24 * 60 * 60_000,
  ).toISOString();
  assert.doesNotThrow(() =>
    validateBookingWindow({ startsAt: exactLimit, durationMinutes: 60, now: NOW }),
  );
});

test("overlapsAnyBusy detects overlap against a list of busy ranges", () => {
  const busy = [
    { startsAt: "2026-12-22T11:00:00.000Z", endsAt: "2026-12-22T12:00:00.000Z" },
    { startsAt: "2026-12-22T14:00:00.000Z", endsAt: "2026-12-22T15:00:00.000Z" },
  ];
  assert.equal(
    overlapsAnyBusy(
      {
        startsAt: "2026-12-22T12:00:00.000Z",
        endsAt: "2026-12-22T13:00:00.000Z",
      },
      busy,
    ),
    false,
  );
  assert.equal(
    overlapsAnyBusy(
      {
        startsAt: "2026-12-22T11:30:00.000Z",
        endsAt: "2026-12-22T12:30:00.000Z",
      },
      busy,
    ),
    true,
  );
});

test("effectiveSessionEnd keeps future planned end and buffers overrun sessions", () => {
  const now = new Date("2026-12-22T10:00:00.000Z");
  const future = effectiveSessionEnd(
    {
      startedAt: "2026-12-22T09:00:00.000Z",
      plannedEndAt: "2026-12-22T10:30:00.000Z",
      minimumMinutesSnapshot: 60,
    },
    now,
  );
  assert.equal(future, Date.parse("2026-12-22T10:30:00.000Z"));

  const overrun = effectiveSessionEnd(
    {
      startedAt: "2026-12-22T08:00:00.000Z",
      plannedEndAt: "2026-12-22T09:00:00.000Z",
      minimumMinutesSnapshot: 60,
    },
    now,
  );
  assert.equal(overrun, now.getTime() + 60 * 60_000);

  const noPlan = effectiveSessionEnd(
    {
      startedAt: "2026-12-22T09:30:00.000Z",
      plannedEndAt: null,
      minimumMinutesSnapshot: 30,
    },
    now,
  );
  assert.equal(noPlan, now.getTime() + 30 * 60_000);
});

test("canCustomerCancelBooking only allows future booked slots", () => {
  const now = new Date("2026-12-22T10:00:00.000Z");
  assert.equal(
    canCustomerCancelBooking(
      { status: "booked", startsAt: "2026-12-22T10:01:00.000Z" },
      now,
    ),
    true,
  );
  assert.equal(
    canCustomerCancelBooking(
      { status: "booked", startsAt: "2026-12-22T10:00:00.000Z" },
      now,
    ),
    false,
  );
  assert.equal(
    canCustomerCancelBooking(
      { status: "seated", startsAt: "2026-12-22T11:00:00.000Z" },
      now,
    ),
    false,
  );
  assert.equal(
    canCustomerCancelBooking(
      { status: "cancelled", startsAt: "2026-12-22T11:00:00.000Z" },
      now,
    ),
    false,
  );
});
