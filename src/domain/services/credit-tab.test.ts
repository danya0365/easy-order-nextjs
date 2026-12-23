import { test } from "node:test";
import assert from "node:assert/strict";

import {
  agingBucket,
  applySettlementToCredit,
  CREDIT_LIMIT_MAX_SATANG,
  isOverdue,
  normalizeCreditAccountInput,
  tabDecision,
  tabDueAt,
  type CreditAccountLike,
} from "./credit-tab";

const account = (over: Partial<CreditAccountLike> = {}): CreditAccountLike => ({
  status: "active",
  creditLimitSatang: 50_000, // ฿500
  outstandingSatang: 0,
  dueDays: 7,
  idCardPhotoKey: "credit-ids/shop/customer-test.jpg",
  idCardConsentAt: "2026-12-23T00:00:00.000Z",
  ...over,
});

test("allows a tab when the order fits inside the remaining credit", () => {
  const d = tabDecision({
    account: account({ outstandingSatang: 20_000 }),
    orderTotalSatang: 15_000,
    hasOverdueBill: false,
  });
  assert.equal(d.allowed, true);
  assert.equal(d.code, "ok");
  assert.equal(d.availableSatang, 15_000);
});

test("denies when the order would exceed the limit", () => {
  const d = tabDecision({
    account: account({ outstandingSatang: 20_000 }),
    orderTotalSatang: 30_001,
    hasOverdueBill: false,
  });
  assert.equal(d.allowed, false);
  assert.equal(d.code, "over-limit");
});

test("an exact fit is allowed (limit is inclusive)", () => {
  const d = tabDecision({
    account: account({ outstandingSatang: 20_000 }),
    orderTotalSatang: 30_000,
    hasOverdueBill: false,
  });
  assert.equal(d.allowed, true);
});

test("no account / closed / suspended are rejected before any math", () => {
  assert.equal(
    tabDecision({ account: null, orderTotalSatang: 100, hasOverdueBill: false }).code,
    "no-account",
  );
  assert.equal(
    tabDecision({
      account: account({ status: "closed" }),
      orderTotalSatang: 100,
      hasOverdueBill: false,
    }).code,
    "closed",
  );
  assert.equal(
    tabDecision({
      account: account({ status: "suspended" }),
      orderTotalSatang: 100,
      hasOverdueBill: false,
    }).code,
    "suspended",
  );
});

test("an account without an ID-card photo/consent cannot open new credit", () => {
  assert.equal(
    tabDecision({
      account: account({ idCardPhotoKey: null }),
      orderTotalSatang: 100,
      hasOverdueBill: false,
    }).code,
    "missing-id-card",
  );
  assert.equal(
    tabDecision({
      account: account({ idCardConsentAt: null }),
      orderTotalSatang: 100,
      hasOverdueBill: false,
    }).code,
    "missing-id-card",
  );
});

test("an overdue bill blocks new tabs even when credit remains", () => {
  const d = tabDecision({
    account: account(),
    orderTotalSatang: 100,
    hasOverdueBill: true,
  });
  assert.equal(d.allowed, false);
  assert.equal(d.code, "overdue");
});

test("zero-amount orders still need an active account", () => {
  assert.equal(
    tabDecision({ account: account(), orderTotalSatang: 0, hasOverdueBill: false }).allowed,
    true,
  );
});

test("due date is the end of the Bangkok day, not the UTC day", () => {
  // 2026-12-14T16:30Z = 23:30 Bangkok on 14 Dec → due 21 Dec 23:59:59.999 BKK.
  assert.equal(
    tabDueAt(new Date("2026-12-14T16:30:00.000Z"), 7),
    "2026-12-21T16:59:59.999Z",
  );
  // 2026-12-14T17:00Z = 00:00 Bangkok on 15 Dec → due 22 Dec.
  assert.equal(
    tabDueAt(new Date("2026-12-14T17:00:00.000Z"), 7),
    "2026-12-22T16:59:59.999Z",
  );
  // dueDays 0 = end of today (Bangkok).
  assert.equal(
    tabDueAt(new Date("2026-12-14T03:00:00.000Z"), 0),
    "2026-12-14T16:59:59.999Z",
  );
});

test("isOverdue compares against the due instant and tolerates null", () => {
  const due = "2026-12-21T16:59:59.999Z";
  assert.equal(isOverdue(due, new Date("2026-12-21T16:59:59.000Z")), false);
  assert.equal(isOverdue(due, new Date("2026-12-21T17:00:00.000Z")), true);
  assert.equal(isOverdue(null, new Date()), false);
});

test("aging buckets count whole Bangkok days past due", () => {
  const due = "2026-12-21T16:59:59.999Z";
  assert.equal(agingBucket(due, new Date("2026-12-21T12:00:00.000Z")), "current");
  assert.equal(agingBucket(due, new Date("2026-12-22T05:00:00.000Z")), "1-7");
  assert.equal(agingBucket(due, new Date("2026-12-28T05:00:00.000Z")), "1-7");
  assert.equal(agingBucket(due, new Date("2027-01-10T05:00:00.000Z")), "8-30");
  assert.equal(agingBucket(due, new Date("2027-02-10T05:00:00.000Z")), "30+");
});

test("auto increase tracks on-time streak, resets on late, raises on Nth", () => {
  const disabled = applySettlementToCredit({
    autoIncreaseEnabled: false,
    creditLimitSatang: 50_000,
    onTimeStreak: 2,
    onTimeClosedBills: 1,
    lateClosedBills: 0,
  });
  assert.deepEqual(disabled, {
    creditLimitSatang: 50_000,
    onTimeStreak: 3,
    increased: false,
  });

  const late = applySettlementToCredit({
    autoIncreaseEnabled: true,
    creditLimitSatang: 50_000,
    onTimeStreak: 2,
    onTimeClosedBills: 1,
    lateClosedBills: 1,
  });
  assert.equal(late.onTimeStreak, 0);
  assert.equal(late.increased, false);

  const raised = applySettlementToCredit({
    autoIncreaseEnabled: true,
    creditLimitSatang: 50_000, // ฿500 → +10% = ฿550 → rounded up to ฿600
    onTimeStreak: 2,
    onTimeClosedBills: 1,
    lateClosedBills: 0,
  });
  assert.deepEqual(raised, {
    creditLimitSatang: 60_000,
    onTimeStreak: 0,
    increased: true,
  });

  const capped = applySettlementToCredit({
    autoIncreaseEnabled: true,
    creditLimitSatang: CREDIT_LIMIT_MAX_SATANG,
    onTimeStreak: 2,
    onTimeClosedBills: 1,
    lateClosedBills: 0,
  });
  assert.equal(capped.increased, false);
  assert.equal(capped.creditLimitSatang, CREDIT_LIMIT_MAX_SATANG);
});

test("account input is validated", () => {
  assert.deepEqual(
    normalizeCreditAccountInput({ creditLimitSatang: 12_345.9, dueDays: 7 }),
    { creditLimitSatang: 12_345, dueDays: 7 },
  );
  assert.throws(() => normalizeCreditAccountInput({ creditLimitSatang: -1, dueDays: 7 }));
  assert.throws(() =>
    normalizeCreditAccountInput({ creditLimitSatang: 1, dueDays: 91 }),
  );
  assert.throws(() =>
    normalizeCreditAccountInput({ creditLimitSatang: 999_999_999, dueDays: 7 }),
  );
});
