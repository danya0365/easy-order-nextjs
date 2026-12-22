/**
 * PS5 / equipment rental billing — pure functions only. Money is integer satang
 * and time is handled as UTC instants (ISO strings). Callers pass the clock in
 * (`endedAt`), so this is fully deterministic and testable.
 *
 * Rules (per the POS spec):
 *   - Time is billed in whole blocks (`billingUnitMinutes`, rounded UP).
 *   - The minimum chargeable duration is `minimumMinutes` (applies even for a
 *     very short session).
 *   - `graceMinutes` forgives only the excess: it is subtracted from the
 *     elapsed time BEFORE block rounding, so a small overrun doesn't add a
 *     block. It never waives the minimum.
 *   - Time past `plannedEndAt` is billed at the overtime rate (falling back to
 *     the normal rate when no overtime rate is set). Overtime is rounded up to
 *     blocks as well.
 *
 * Example: 100฿/hr, 60-minute blocks, minimum 60, grace 5, planned 60.
 *   65 min elapsed → effective 60 → 1 block → 100฿.
 *   66 min elapsed → effective 61 → regular 60 + overtime 1→60 → 200฿.
 */
import type { RentalResourceKind } from "../entities";

export const RENTAL_MAX_RATE_SATANG = 10_000_000; // ฿100,000 / hour
export const RENTAL_MAX_UNIT_MINUTES = 24 * 60;
export const RENTAL_DEFAULT_BILLING_UNIT_MINUTES = 60;
export const RENTAL_DEFAULT_MINIMUM_MINUTES = 60;
export const RENTAL_MAX_PLANNED_MINUTES = 24 * 60;

export interface RentalBillingRuleLike {
  /** Normal hourly rate (satang). */
  hourlyRateSatang: number;
  /** Overtime hourly rate; null = same as the normal rate. */
  overtimeRateSatang: number | null;
  billingUnitMinutes: number;
  minimumMinutes: number;
  graceMinutes: number;
}

export interface RentalChargeInput extends RentalBillingRuleLike {
  startedAt: string;
  endedAt: string;
  /** Planned end; when present, time after it is overtime. */
  plannedEndAt?: string | null;
}

export interface RentalChargeBreakdown {
  /** Elapsed whole minutes (rounded up, before grace). */
  durationMinutes: number;
  /** Minutes actually billed (regular + overtime, after minimum/blocks). */
  billableMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  graceMinutesApplied: number;
  rateSatangPerHour: number;
  overtimeRateSatangPerHour: number;
  regularChargeSatang: number;
  overtimeChargeSatang: number;
  totalSatang: number;
  minimumApplied: boolean;
  /** Planned duration in minutes (null when no planned end was set). */
  plannedMinutes: number | null;
}

function parseInstant(value: string, label: string): number {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error(`${label}ไม่ถูกต้อง`);
  return ms;
}

function intInRange(
  value: number,
  min: number,
  max: number,
  label: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label}ไม่ถูกต้อง`);
  }
  return value;
}

/** Elapsed whole minutes, rounded up (a partial minute counts as one). */
export function rentalDurationMinutes(startedAt: string, endedAt: string): number {
  const start = parseInstant(startedAt, "เวลาเริ่ม");
  const end = parseInstant(endedAt, "เวลาสิ้นสุด");
  if (end < start) throw new Error("เวลาสิ้นสุดต้องไม่ก่อนเวลาเริ่ม");
  return Math.ceil((end - start) / 60_000);
}

/** Round minutes up to the next billing block. */
export function roundUpToBlock(minutes: number, unitMinutes: number): number {
  const unit = Math.max(1, Math.trunc(unitMinutes));
  const m = Math.max(0, Math.trunc(minutes));
  return Math.ceil(m / unit) * unit;
}

/** Charge for `minutes` at an hourly rate, rounded up to whole satang. */
function chargeForMinutes(minutes: number, hourlyRateSatang: number): number {
  if (minutes <= 0 || hourlyRateSatang <= 0) return 0;
  return Math.ceil((minutes * hourlyRateSatang) / 60);
}

/**
 * Quote a rental charge from the session snapshots. Throws on invalid times or
 * malformed rules (Thai messages, ready for the form layer).
 */
export function quoteRentalCharge(
  input: RentalChargeInput,
): RentalChargeBreakdown {
  const start = parseInstant(input.startedAt, "เวลาเริ่ม");
  const end = parseInstant(input.endedAt, "เวลาสิ้นสุด");
  if (end < start) throw new Error("เวลาสิ้นสุดต้องไม่ก่อนเวลาเริ่ม");

  const unitMinutes = intInRange(
    input.billingUnitMinutes,
    1,
    RENTAL_MAX_UNIT_MINUTES,
    "หน่วยคิดเงิน (นาที)",
  );
  const minimumMinutes = intInRange(
    input.minimumMinutes,
    0,
    RENTAL_MAX_UNIT_MINUTES,
    "เวลาขั้นต่ำ (นาที)",
  );
  const graceMinutes = intInRange(
    input.graceMinutes,
    0,
    RENTAL_MAX_UNIT_MINUTES,
    "เวลาเผื่อฟรี (นาที)",
  );
  const rateSatangPerHour = intInRange(
    input.hourlyRateSatang,
    0,
    RENTAL_MAX_RATE_SATANG,
    "อัตราค่าเช่าต่อชั่วโมง",
  );
  const overtimeRateSatangPerHour =
    input.overtimeRateSatang === null
      ? rateSatangPerHour
      : intInRange(
          input.overtimeRateSatang,
          0,
          RENTAL_MAX_RATE_SATANG,
          "อัตราค่าเช่าเกินเวลา",
        );

  const durationMinutes = Math.ceil((end - start) / 60_000);
  const graceMinutesApplied = Math.min(graceMinutes, durationMinutes);
  const effectiveMinutes = Math.max(0, durationMinutes - graceMinutesApplied);

  let plannedMinutes: number | null = null;
  if (input.plannedEndAt) {
    const planned = parseInstant(input.plannedEndAt, "เวลาสิ้นสุดที่วางแผน");
    if (planned > start) {
      plannedMinutes = Math.ceil((planned - start) / 60_000);
    }
  }

  const regularRawMinutes =
    plannedMinutes === null
      ? effectiveMinutes
      : Math.min(effectiveMinutes, plannedMinutes);
  const overtimeRawMinutes =
    plannedMinutes === null
      ? 0
      : Math.max(0, effectiveMinutes - plannedMinutes);

  const regularMinutes = Math.max(
    minimumMinutes,
    roundUpToBlock(regularRawMinutes, unitMinutes),
  );
  const overtimeMinutes = roundUpToBlock(overtimeRawMinutes, unitMinutes);

  const regularChargeSatang = chargeForMinutes(
    regularMinutes,
    rateSatangPerHour,
  );
  const overtimeChargeSatang = chargeForMinutes(
    overtimeMinutes,
    overtimeRateSatangPerHour,
  );

  return {
    durationMinutes,
    billableMinutes: regularMinutes + overtimeMinutes,
    regularMinutes,
    overtimeMinutes,
    graceMinutesApplied,
    rateSatangPerHour,
    overtimeRateSatangPerHour,
    regularChargeSatang,
    overtimeChargeSatang,
    totalSatang: regularChargeSatang + overtimeChargeSatang,
    minimumApplied:
      minimumMinutes > 0 && regularRawMinutes < minimumMinutes,
    plannedMinutes,
  };
}

export interface RentalResourceRuleInput {
  hourlyRateSatang: number;
  overtimeRateSatang?: number | null;
  billingUnitMinutes?: number;
  minimumMinutes?: number;
  graceMinutes?: number;
}

export interface ValidatedRentalResourceRule {
  hourlyRateSatang: number;
  overtimeRateSatang: number | null;
  billingUnitMinutes: number;
  minimumMinutes: number;
  graceMinutes: number;
}

/** Validate/normalize an owner-entered resource rule (throws Thai messages). */
export function normalizeRentalResourceRule(
  input: RentalResourceRuleInput,
): ValidatedRentalResourceRule {
  const hourlyRateSatang = intInRange(
    input.hourlyRateSatang,
    0,
    RENTAL_MAX_RATE_SATANG,
    "อัตราค่าเช่าต่อชั่วโมง",
  );
  const overtimeRateSatang =
    input.overtimeRateSatang === undefined || input.overtimeRateSatang === null
      ? null
      : intInRange(
          input.overtimeRateSatang,
          0,
          RENTAL_MAX_RATE_SATANG,
          "อัตราค่าเช่าเกินเวลา",
        );
  const billingUnitMinutes = intInRange(
    input.billingUnitMinutes ?? RENTAL_DEFAULT_BILLING_UNIT_MINUTES,
    1,
    RENTAL_MAX_UNIT_MINUTES,
    "หน่วยคิดเงิน (นาที)",
  );
  const minimumMinutes = intInRange(
    input.minimumMinutes ?? RENTAL_DEFAULT_MINIMUM_MINUTES,
    0,
    RENTAL_MAX_UNIT_MINUTES,
    "เวลาขั้นต่ำ (นาที)",
  );
  const graceMinutes = intInRange(
    input.graceMinutes ?? 0,
    0,
    RENTAL_MAX_UNIT_MINUTES,
    "เวลาเผื่อฟรี (นาที)",
  );
  return {
    hourlyRateSatang,
    overtimeRateSatang,
    billingUnitMinutes,
    minimumMinutes,
    graceMinutes,
  };
}

/** Human label for the resource kind. */
export function rentalKindLabel(kind: RentalResourceKind): string {
  return kind === "ps5" ? "PS5" : "อื่น ๆ";
}
