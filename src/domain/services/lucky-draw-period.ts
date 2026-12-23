import type {
  LuckyDrawCampaign,
  LuckyDrawScheduleConfig,
} from "../entities";
import { creditDayWindow } from "./credit";

/**
 * Lucky Draw periods use Asia/Bangkok calendar boundaries.
 *
 * - manual: one period covering [campaign.startsAt, min(campaign.endsAt, now)].
 * - monthly: a calendar month [1st 00:00, 1st next month 00:00) Bangkok; the
 *   draw runs on the configured day/time of the FOLLOWING month (so it always
 *   covers a complete month) and catches up the latest due period via cron.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface LuckyDrawPeriod {
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  scheduledFor: string | null;
}

export function monthKeyOfDate(d: Date): string {
  // Shift to Bangkok (+7h) before slicing the UTC ISO date.
  return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 7);
}

export function nextMonthKey(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) throw new Error("invalid month key");
  const year = Number(m[1]);
  const month = Number(m[2]);
  const d = new Date(Date.UTC(year, month, 1)); // month is 1-based → next month (0-based)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Bangkok calendar month window [start, end) for a "YYYY-MM" key. */
export function monthWindow(monthKey: string): {
  key: string;
  start: Date;
  end: Date;
} {
  const m = MONTH_RE.exec(monthKey);
  if (!m) throw new Error("invalid month key");
  const firstYmd = `${monthKey}-01`;
  const start = creditDayWindow(firstYmd, "00:00").start;
  const nextKey = nextMonthKey(monthKey);
  const end = creditDayWindow(`${nextKey}-01`, "00:00").start;
  return { key: monthKey, start, end };
}

/** Bangkok wall clock date/time → UTC Date. */
export function bangkokDateTimeToUtc(ymd: string, time: string): Date {
  const t = TIME_RE.test(time) ? time : "09:00";
  return new Date(`${ymd}T${t}:00+07:00`);
}

/**
 * When a monthly period is scheduled to be drawn: the configured day/time in
 * the month AFTER the period's month (clamped to that month's last day).
 */
export function monthlyScheduledFor(
  periodKey: string,
  config: LuckyDrawScheduleConfig | null | undefined,
): string {
  const rawDay = Number(config?.dayOfMonth ?? 1);
  const day = Number.isFinite(rawDay)
    ? Math.min(31, Math.max(1, Math.trunc(rawDay)))
    : 1;
  const time =
    typeof config?.time === "string" && TIME_RE.test(config.time)
      ? config.time
      : "09:00";
  const nextKey = nextMonthKey(periodKey);
  const [y, mo] = nextKey.split("-").map(Number);
  const clampedDay = Math.min(day, daysInMonth(y, mo));
  const ymd = `${nextKey}-${String(clampedDay).padStart(2, "0")}`;
  return bangkokDateTimeToUtc(ymd, time).toISOString();
}

/** Manual draw period: from campaign start to min(campaign end, now). */
export function manualPeriod(
  campaign: Pick<LuckyDrawCampaign, "startsAt" | "endsAt">,
  now: Date,
): LuckyDrawPeriod {
  const startMs = Date.parse(campaign.startsAt);
  const endMs = Date.parse(campaign.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error("ช่วงเวลาแคมเปญไม่ถูกต้อง");
  }
  const nowMs = now.getTime();
  if (nowMs < startMs) {
    throw new Error("ยังไม่ถึงเวลาเริ่มแคมเปญ");
  }
  const periodEndMs = Math.min(endMs, nowMs);
  if (periodEndMs <= startMs) {
    throw new Error("ช่วงเวลาแคมเปญสิ้นสุดแล้ว");
  }
  return {
    periodKey: "manual",
    periodStart: new Date(startMs).toISOString(),
    periodEnd: new Date(periodEndMs).toISOString(),
    scheduledFor: now.toISOString(),
  };
}

export interface MonthlyCandidate extends LuckyDrawPeriod {
  periodKey: string;
  scheduledFor: string;
}

/**
 * Monthly periods that are due at `now` and not yet drawn.
 * A period is due once its scheduledFor instant has passed; the period itself
 * is always a completed calendar month intersected with the campaign window.
 * Bounded to the most recent 24 periods to avoid runaway backfills.
 */
export function dueMonthlyPeriods(
  campaign: Pick<
    LuckyDrawCampaign,
    | "startsAt"
    | "endsAt"
    | "scheduleType"
    | "scheduleConfig"
  >,
  now: Date,
  existingPeriodKeys: ReadonlySet<string> = new Set(),
): MonthlyCandidate[] {
  if (campaign.scheduleType !== "monthly") return [];
  const startMs = Date.parse(campaign.startsAt);
  const endMs = Date.parse(campaign.endsAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return [];

  const startMonth = monthKeyOfDate(new Date(startMs));
  const firstMonthMs = monthWindow(startMonth).start.getTime();
  // Walk months forward from the campaign start month (max 36 months).
  const months: string[] = [];
  let key = startMonth;
  for (let i = 0; i < 36; i++) {
    const w = monthWindow(key);
    if (w.start.getTime() >= endMs) break;
    months.push(key);
    key = nextMonthKey(key);
  }
  void firstMonthMs;

  const out: MonthlyCandidate[] = [];
  for (const m of months) {
    const w = monthWindow(m);
    const pStartMs = Math.max(w.start.getTime(), startMs);
    const pEndMs = Math.min(w.end.getTime(), endMs);
    if (pEndMs <= pStartMs) continue;
    const scheduledFor = monthlyScheduledFor(m, campaign.scheduleConfig);
    if (Date.parse(scheduledFor) > now.getTime()) continue;
    if (existingPeriodKeys.has(m)) continue;
    out.push({
      periodKey: m,
      periodStart: new Date(pStartMs).toISOString(),
      periodEnd: new Date(pEndMs).toISOString(),
      scheduledFor,
    });
  }
  return out.slice(-24);
}

export function prevMonthKey(monthKey: string): string {
  const m = MONTH_RE.exec(monthKey);
  if (!m) throw new Error("invalid month key");
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Upcoming next monthly draw instant (for display), or null. */
export function nextMonthlyScheduledFor(
  campaign: Pick<LuckyDrawCampaign, "scheduleType" | "scheduleConfig">,
  now: Date,
): string | null {
  if (campaign.scheduleType !== "monthly") return null;
  // A draw scheduled in the current month belongs to the previous period
  // (e.g. day 5 draw on Dec 5 covers November) so start from last month.
  let month = prevMonthKey(monthKeyOfDate(now));
  for (let i = 0; i < 14; i++) {
    const sched = monthlyScheduledFor(month, campaign.scheduleConfig);
    if (Date.parse(sched) > now.getTime()) return sched;
    month = nextMonthKey(month);
  }
  return null;
}

/** Days between two ISO instants (for campaign length sanity checks). */
export function campaignDurationDays(startsAt: string, endsAt: string): number {
  const s = Date.parse(startsAt);
  const e = Date.parse(endsAt);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return NaN;
  return (e - s) / DAY_MS;
}
