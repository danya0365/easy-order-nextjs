/**
 * Customer credit ("tab" / ลงบัญชี) policy — the single place that decides
 * whether a customer may put an order on their tab, when the bill is due, and
 * how overdue it is. Pure functions only: callers pass the clock in.
 *
 * Money stays in satang (integers). Day boundaries follow Asia/Bangkok via the
 * helpers in `./credit` — never the runtime's local timezone.
 */

import { addDaysYmd, creditDayOf, creditDayWindow } from "./credit";

export type CreditAccountStatus = "active" | "suspended" | "closed";

/** Hard caps so a typo can't issue an unlimited credit line. */
export const CREDIT_LIMIT_MAX_SATANG = 100_000_000; // ฿1,000,000
export const CREDIT_DUE_DAYS_MAX = 90;
export const CREDIT_DUE_DAYS_DEFAULT = 7;

export interface CreditAccountLike {
  status: CreditAccountStatus;
  creditLimitSatang: number;
  outstandingSatang: number;
  dueDays: number;
  /** Private debtor ID-card photo key — required before new credit. */
  idCardPhotoKey: string | null;
  /** Recorded PDPA notice/consent timestamp — required with the photo. */
  idCardConsentAt: string | null;
}

/** True when the debtor ID-card photo and its PDPA consent are on file. */
export function hasCreditIdCard(
  account: Pick<CreditAccountLike, "idCardPhotoKey" | "idCardConsentAt"> | null,
): boolean {
  return !!account?.idCardPhotoKey && !!account?.idCardConsentAt;
}

export type TabDenialCode =
  | "ok"
  | "no-account"
  | "closed"
  | "suspended"
  | "missing-id-card"
  | "over-limit"
  | "overdue";

export interface TabDecision {
  allowed: boolean;
  code: TabDenialCode;
  /** Remaining credit after this order (0 when denied). */
  availableSatang: number;
}

/**
 * May this customer place an order on their tab right now?
 * `hasOverdueBill` is supplied by the caller (it needs the open bills), so this
 * stays a pure function.
 */
export function tabDecision(input: {
  account: CreditAccountLike | null;
  orderTotalSatang: number;
  hasOverdueBill: boolean;
}): TabDecision {
  const { account, hasOverdueBill } = input;
  const total = Math.max(0, Math.floor(input.orderTotalSatang));
  if (!account) return { allowed: false, code: "no-account", availableSatang: 0 };
  if (account.status === "closed")
    return { allowed: false, code: "closed", availableSatang: 0 };
  if (account.status === "suspended")
    return { allowed: false, code: "suspended", availableSatang: 0 };
  if (!hasCreditIdCard(account)) {
    return { allowed: false, code: "missing-id-card", availableSatang: 0 };
  }
  if (hasOverdueBill) return { allowed: false, code: "overdue", availableSatang: 0 };

  const limit = Math.max(0, Math.floor(account.creditLimitSatang));
  const outstanding = Math.max(0, Math.floor(account.outstandingSatang));
  const available = Math.max(0, limit - outstanding);
  if (total > available) {
    return { allowed: false, code: "over-limit", availableSatang: available };
  }
  return { allowed: true, code: "ok", availableSatang: available - total };
}

/**
 * Due instant for a bill placed at `now`: end of the Bangkok calendar day
 * `dueDays` days after the order day (0 = due at the end of today).
 */
export function tabDueAt(now: Date, dueDays: number): string {
  const days = Math.min(
    CREDIT_DUE_DAYS_MAX,
    Math.max(0, Math.floor(dueDays) || 0),
  );
  const orderDay = creditDayOf(now, "00:00");
  const dueDay = addDaysYmd(orderDay, days);
  // End of dueDay = start of the next Bangkok day, minus 1ms.
  const next = creditDayWindow(addDaysYmd(dueDay, 1), "00:00").start;
  return new Date(next.getTime() - 1).toISOString();
}

export function isOverdue(dueAt: string | null, now: Date): boolean {
  if (!dueAt) return false;
  const ms = Date.parse(dueAt);
  return Number.isFinite(ms) && now.getTime() > ms;
}

export type AgingBucket = "current" | "1-7" | "8-30" | "30+";

/** Stable display order for aging reports (never due → 30+ days late). */
export const AGING_BUCKETS = [
  "current",
  "1-7",
  "8-30",
  "30+",
] as const satisfies readonly AgingBucket[];

/** How late a bill is, in whole Bangkok days, bucketed for the debtor report. */
export function agingBucket(dueAt: string | null, now: Date): AgingBucket {
  if (!dueAt) return "current";
  const ms = Date.parse(dueAt);
  if (!Number.isFinite(ms) || now.getTime() <= ms) return "current";
  const dueDay = creditDayOf(new Date(ms), "00:00");
  const today = creditDayOf(now, "00:00");
  const days = Math.floor(
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDay}T00:00:00Z`)) /
      86_400_000,
  );
  if (days <= 7) return "1-7";
  if (days <= 30) return "8-30";
  return "30+";
}

/** Auto limit increase: every N on-time settled bills raises the cap by 10%. */
export const CREDIT_AUTO_INCREASE_STREAK = 3;
export const CREDIT_AUTO_INCREASE_PERCENT = 10;
/** Increase is rounded up to a tidy ฿100 step so the cap always moves. */
const AUTO_INCREASE_STEP_SATANG = 10_000;

/**
 * Fold a settlement's closed bills into the account's on-time streak, raising
 * the cap when the streak reaches the threshold (only if enabled).
 * Any closed bill that was already overdue resets the streak to zero.
 */
export function applySettlementToCredit(input: {
  autoIncreaseEnabled: boolean;
  creditLimitSatang: number;
  onTimeStreak: number;
  /** Bills that became fully paid by this settlement and were not overdue. */
  onTimeClosedBills: number;
  /** Bills that became fully paid by this settlement and were overdue. */
  lateClosedBills: number;
}): { creditLimitSatang: number; onTimeStreak: number; increased: boolean } {
  const limit = Math.max(0, Math.floor(input.creditLimitSatang));
  if (input.lateClosedBills > 0) {
    return { creditLimitSatang: limit, onTimeStreak: 0, increased: false };
  }
  const streak =
    Math.max(0, Math.floor(input.onTimeStreak)) +
    Math.max(0, Math.floor(input.onTimeClosedBills));
  if (!input.autoIncreaseEnabled || streak < CREDIT_AUTO_INCREASE_STREAK) {
    return { creditLimitSatang: limit, onTimeStreak: streak, increased: false };
  }
  const raw = (limit * (100 + CREDIT_AUTO_INCREASE_PERCENT)) / 100;
  const rounded =
    Math.ceil(raw / AUTO_INCREASE_STEP_SATANG) * AUTO_INCREASE_STEP_SATANG;
  const next = Math.min(CREDIT_LIMIT_MAX_SATANG, rounded);
  if (next <= limit) {
    return { creditLimitSatang: limit, onTimeStreak: 0, increased: false };
  }
  return { creditLimitSatang: next, onTimeStreak: 0, increased: true };
}

/** Validate an owner-entered credit line; throws Thai messages for the form. */
export function normalizeCreditAccountInput(input: {
  creditLimitSatang: number;
  dueDays: number;
}): { creditLimitSatang: number; dueDays: number } {
  const limit = Math.floor(input.creditLimitSatang);
  if (!Number.isFinite(limit) || limit < 0) {
    throw new Error("วงเงินเชื่อต้องเป็นจำนวนเงินไม่ติดลบ");
  }
  if (limit > CREDIT_LIMIT_MAX_SATANG) {
    throw new Error(
      `วงเงินเชื่อต้องไม่เกิน ${CREDIT_LIMIT_MAX_SATANG / 100} บาท`,
    );
  }
  const due = Math.floor(input.dueDays);
  if (!Number.isFinite(due) || due < 0 || due > CREDIT_DUE_DAYS_MAX) {
    throw new Error(`จำนวนวันครบกำหนดต้องอยู่ระหว่าง 0–${CREDIT_DUE_DAYS_MAX}`);
  }
  return { creditLimitSatang: limit, dueDays: due };
}
