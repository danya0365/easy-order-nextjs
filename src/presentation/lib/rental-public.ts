/**
 * Pure helpers for the public rental booking page (client-safe): serializable
 * day availability, 30-minute start-slot grid, conflict checks and estimates.
 * All wall-clock math is Asia/Bangkok; instants are UTC ISO strings.
 */
import type { RentalAvailability } from "@/src/application/use-cases/rental/ListRentalAvailabilityUseCase";
import type { RentalBusyInterval } from "@/src/domain/entities";
import { overlapsAnyBusy } from "@/src/domain/services/rental-booking";
import { bangkokLocalToIso } from "@/src/presentation/lib/bangkok-time";
import { formatDate } from "@/src/presentation/lib/format-date";

export interface PublicRentalResource {
  id: string;
  name: string;
  hourlyRateSatang: number;
  minimumMinutes: number;
  billingUnitMinutes: number;
  busy: RentalBusyInterval[];
}

export interface PublicRentalDay {
  date: string;
  resources: PublicRentalResource[];
}

export interface PublicSlotWindow {
  startsAt: string;
  endsAt: string;
}

/** Start slots are offered every 30 minutes from 00:00 to 23:30. */
export const PUBLIC_SLOT_STEP_MINUTES = 30;
export const PUBLIC_SLOT_TIMES: readonly string[] = Array.from(
  { length: (24 * 60) / PUBLIC_SLOT_STEP_MINUTES },
  (_, i) => {
    const minutes = i * PUBLIC_SLOT_STEP_MINUTES;
    const h = String(Math.floor(minutes / 60)).padStart(2, "0");
    const m = String(minutes % 60).padStart(2, "0");
    return `${h}:${m}`;
  },
);

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Only "today" through "today + 30 days" can be booked/checked. */
export function isPublicRentalDate(
  date: string,
  today: string,
  maxDate: string,
): boolean {
  return YMD_RE.test(date) && date >= today && date <= maxDate;
}

/** Fall back to `today` when the query param is missing or out of range. */
export function resolvePublicRentalDate(
  raw: string | null | undefined,
  today: string,
  maxDate: string,
): string {
  return raw && isPublicRentalDate(raw, today, maxDate) ? raw : today;
}

export function toPublicRentalDay(
  availability: RentalAvailability,
): PublicRentalDay {
  return {
    date: availability.date,
    resources: availability.resources.map(({ resource, busy }) => ({
      id: resource.id,
      name: resource.name,
      hourlyRateSatang: resource.hourlyRateSatang,
      minimumMinutes: resource.minimumMinutes,
      billingUnitMinutes: resource.billingUnitMinutes,
      busy,
    })),
  };
}

/** ISO window for a Bangkok `date` + `HH:MM` start and duration. */
export function publicSlotWindow(
  date: string,
  time: string,
  durationMinutes: number,
): PublicSlotWindow | null {
  const startsAt = bangkokLocalToIso(`${date}T${time}`);
  if (!startsAt) return null;
  const startMs = Date.parse(startsAt);
  if (!Number.isFinite(startMs) || durationMinutes <= 0) return null;
  return {
    startsAt,
    endsAt: new Date(startMs + durationMinutes * 60_000).toISOString(),
  };
}

/**
 * A slot is bookable when it starts in the future and doesn't overlap any busy
 * interval (existing booking or running session) of the resource.
 */
export function isSlotFreeForResource(
  resource: Pick<PublicRentalResource, "busy">,
  window: PublicSlotWindow,
  nowMs: number,
): boolean {
  const startMs = Date.parse(window.startsAt);
  if (!Number.isFinite(startMs) || startMs <= nowMs) return false;
  return !overlapsAnyBusy(window, resource.busy);
}

/**
 * First free start slot for a resource; prefers `preferredTime` (default 10:00)
 * and falls back to the earliest free slot of the day.
 */
export function findFirstFreeSlot(
  day: PublicRentalDay,
  resourceId: string,
  durationMinutes: number,
  nowMs: number,
  preferredTime = "10:00",
): string | null {
  const resource = day.resources.find((r) => r.id === resourceId);
  if (!resource) return null;
  let fallback: string | null = null;
  for (const time of PUBLIC_SLOT_TIMES) {
    const window = publicSlotWindow(day.date, time, durationMinutes);
    if (!window || !isSlotFreeForResource(resource, window, nowMs)) continue;
    if (time >= preferredTime) return time;
    if (!fallback) fallback = time;
  }
  return fallback;
}

/** Display a Bangkok `YYYY-MM-DD` day as a Thai date (e.g. "23 ธ.ค. 2569"). */
export function formatPublicRentalDate(ymd: string): string {
  const iso = bangkokLocalToIso(`${ymd}T00:00`);
  return iso ? formatDate(iso) : ymd;
}

/**
 * Rough estimate shown before booking (the shop bills actual time at checkout):
 * rounds up to billing blocks, applies the minimum, then the hourly rate.
 */
export function estimateRentalChargeSatang(
  resource: Pick<
    PublicRentalResource,
    "hourlyRateSatang" | "minimumMinutes" | "billingUnitMinutes"
  >,
  durationMinutes: number,
): number {
  if (durationMinutes <= 0 || resource.hourlyRateSatang <= 0) return 0;
  const unit = Math.max(1, Math.trunc(resource.billingUnitMinutes));
  const rounded = Math.ceil(durationMinutes / unit) * unit;
  const billed = Math.max(resource.minimumMinutes, rounded);
  return Math.ceil((billed * resource.hourlyRateSatang) / 60);
}
