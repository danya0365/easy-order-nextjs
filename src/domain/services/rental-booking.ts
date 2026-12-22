/**
 * Rental booking rules — pure functions only. All times are UTC instants;
 * Bangkok-day grouping is handled by callers via `creditDayWindow`.
 */
export const RENTAL_BOOKING_MIN_MINUTES = 30;
export const RENTAL_BOOKING_MAX_MINUTES = 480;
export const RENTAL_BOOKING_MAX_ADVANCE_DAYS = 30;
/** Cron reminder window: bookings starting within this many minutes get a heads-up. */
export const RENTAL_BOOKING_REMINDER_WINDOW_MINUTES = 24 * 60;

export interface BookingWindowInput {
  startsAt: string;
  durationMinutes: number;
  /** Server clock (tests pass a fixed instant). */
  now: Date;
}

export interface ValidatedBookingWindow {
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
}

/** Half-open interval overlap: [aStart, aEnd) ∩ [bStart, bEnd) ≠ ∅. */
export function rangesOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Validate a requested booking window against the server clock. */
export function validateBookingWindow(
  input: BookingWindowInput,
): ValidatedBookingWindow {
  const { durationMinutes } = input;
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < RENTAL_BOOKING_MIN_MINUTES ||
    durationMinutes > RENTAL_BOOKING_MAX_MINUTES
  ) {
    throw new Error(
      `ระยะเวลาจองต้องอยู่ระหว่าง ${RENTAL_BOOKING_MIN_MINUTES}–${RENTAL_BOOKING_MAX_MINUTES} นาที`,
    );
  }
  const startMs = Date.parse(input.startsAt);
  if (!Number.isFinite(startMs)) {
    throw new Error("เวลาที่จองไม่ถูกต้อง");
  }
  if (startMs < input.now.getTime()) {
    throw new Error("จองได้เฉพาะเวลาในอนาคต");
  }
  const maxStartMs =
    input.now.getTime() + RENTAL_BOOKING_MAX_ADVANCE_DAYS * 24 * 60 * 60_000;
  if (startMs > maxStartMs) {
    throw new Error(
      `จองล่วงหน้าได้ไม่เกิน ${RENTAL_BOOKING_MAX_ADVANCE_DAYS} วัน`,
    );
  }
  const endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
  return {
    startsAt: new Date(startMs).toISOString(),
    endsAt,
    durationMinutes,
  };
}

/** Whether a candidate interval overlaps any of the busy intervals. */
export function overlapsAnyBusy(
  candidate: { startsAt: string; endsAt: string },
  busy: readonly { startsAt: string; endsAt: string }[],
): boolean {
  const start = Date.parse(candidate.startsAt);
  const end = Date.parse(candidate.endsAt);
  return busy.some((b) =>
    rangesOverlap(start, end, Date.parse(b.startsAt), Date.parse(b.endsAt)),
  );
}

/**
 * Effective end of a running rental session for occupancy/availability.
 * Uses the planned end when it is still in the future; once overrun, reserves
 * at least the resource's minimum block from `now` so an active session never
 * looks "free" just because its planned end has passed.
 */
export function effectiveSessionEnd(
  session: {
    startedAt: string;
    plannedEndAt: string | null;
    minimumMinutesSnapshot: number;
  },
  now: Date,
): number {
  const startMs = Date.parse(session.startedAt);
  const plannedMs = session.plannedEndAt
    ? Date.parse(session.plannedEndAt)
    : startMs + session.minimumMinutesSnapshot * 60_000;
  const nowMs = now.getTime();
  return plannedMs > nowMs
    ? plannedMs
    : nowMs + session.minimumMinutesSnapshot * 60_000;
}

/** A customer may self-cancel only a still-`booked` slot that hasn't started. */
export function canCustomerCancelBooking(
  booking: { status: string; startsAt: string },
  now: Date,
): boolean {
  return (
    booking.status === "booked" &&
    Date.parse(booking.startsAt) > now.getTime()
  );
}
