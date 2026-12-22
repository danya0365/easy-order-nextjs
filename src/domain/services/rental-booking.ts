/**
 * Rental booking rules — pure functions only. All times are UTC instants;
 * Bangkok-day grouping is handled by callers via `creditDayWindow`.
 */
export const RENTAL_BOOKING_MIN_MINUTES = 30;
export const RENTAL_BOOKING_MAX_MINUTES = 480;
export const RENTAL_BOOKING_MAX_ADVANCE_DAYS = 30;
/** Cron reminder window: bookings starting within this many minutes get a heads-up. */
export const RENTAL_BOOKING_REMINDER_WINDOW_MINUTES = 24 * 60;
/** How long an unpaid public booking deposit holds the slot before expiry. */
export const RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES = 60;
/**
 * Customer self-cancellations at least this many hours before the start get
 * their paid deposit refunded; closer to the start (or a no-show) forfeits it.
 */
export const RENTAL_DEPOSIT_FREE_CANCEL_HOURS = 6;
/** Statuses that reserve the calendar slot. */
export const BLOCKING_BOOKING_STATUSES = ["pending", "booked"] as const;
/** Waitlist entries still eligible for notification/conversion. */
export const ACTIVE_WAITLIST_STATUSES = ["waiting", "notified"] as const;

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

/** A customer may self-cancel a still-pending/booked slot that hasn't started. */
export function canCustomerCancelBooking(
  booking: { status: string; startsAt: string },
  now: Date,
): boolean {
  return (
    (booking.status === "pending" || booking.status === "booked") &&
    Date.parse(booking.startsAt) > now.getTime()
  );
}

/** Whether a booking still needs the shop to approve it. */
export function bookingNeedsApproval(booking: {
  status: string;
  approvalRequired: boolean;
  confirmedAt: string | null;
}): boolean {
  return (
    booking.status === "pending" &&
    booking.approvalRequired &&
    !booking.confirmedAt
  );
}

/** Whether a booking still has an unpaid required deposit. */
export function bookingNeedsDeposit(booking: {
  status: string;
  depositSatang: number;
  depositStatus: string;
}): boolean {
  return (
    booking.status === "pending" &&
    booking.depositSatang > 0 &&
    booking.depositStatus === "unpaid"
  );
}

/** A pending hold expires when its deposit deadline passes or the slot starts. */
export function shouldExpirePendingBooking(
  booking: {
    status: string;
    startsAt: string;
    paymentDueAt: string | null;
  },
  now: Date,
): boolean {
  if (booking.status !== "pending") return false;
  const nowMs = now.getTime();
  if (booking.paymentDueAt && Date.parse(booking.paymentDueAt) <= nowMs) {
    return true;
  }
  return Date.parse(booking.startsAt) <= nowMs;
}

/** Whether a waitlist entry can still be notified / converted. */
export function canUseWaitlistEntry(
  entry: { status: string; endsAt: string },
  now: Date,
): boolean {
  return (
    (entry.status === "waiting" || entry.status === "notified") &&
    Date.parse(entry.endsAt) > now.getTime()
  );
}

/** A booking can be rescheduled while it still holds the slot and hasn't started. */
export function canRescheduleBooking(
  booking: { status: string; startsAt: string },
  now: Date,
): boolean {
  return (
    (booking.status === "pending" || booking.status === "booked") &&
    Date.parse(booking.startsAt) > now.getTime()
  );
}

/**
 * Decide what happens to a paid deposit when a booking ends without service.
 * Shop-side cancel/reject and expired holds always refund; a no-show forfeits;
 * a customer cancel refunds only when made before the free-cancel cutoff.
 */
export function resolveDepositOnTerminalStatus(input: {
  booking: { depositStatus: string; startsAt: string };
  status: "cancelled" | "rejected" | "expired" | "no_show";
  actor: "shop" | "customer" | "system";
  now: Date;
}): "refunded" | "forfeited" | null {
  if (input.booking.depositStatus !== "paid") return null;
  if (input.status === "no_show") return "forfeited";
  if (input.status === "rejected" || input.status === "expired") return "refunded";
  if (input.actor !== "customer") return "refunded";
  const cutoffMs =
    Date.parse(input.booking.startsAt) -
    RENTAL_DEPOSIT_FREE_CANCEL_HOURS * 60 * 60_000;
  return input.now.getTime() <= cutoffMs ? "refunded" : "forfeited";
}

/** A customer may self-cancel an active waitlist entry before its window ends. */
export function canCustomerCancelWaitlist(
  entry: { status: string; endsAt: string },
  now: Date,
): boolean {
  return canUseWaitlistEntry(entry, now);
}
