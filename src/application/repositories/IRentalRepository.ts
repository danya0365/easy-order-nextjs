import type {
  RentalBooking,
  RentalBookingStatus,
  RentalBookingView,
  RentalResource,
  RentalResourceKind,
  RentalSession,
  RentalSessionStatus,
  RentalSessionView,
} from "@/src/domain/entities";

export interface CreateRentalResourceInput {
  shopId: string;
  name: string;
  kind?: RentalResourceKind;
  hourlyRateSatang: number;
  overtimeRateSatang?: number | null;
  billingUnitMinutes?: number;
  minimumMinutes?: number;
  graceMinutes?: number;
  sortOrder?: number;
}

export interface UpdateRentalResourceInput {
  name?: string;
  kind?: RentalResourceKind;
  hourlyRateSatang?: number;
  overtimeRateSatang?: number | null;
  billingUnitMinutes?: number;
  minimumMinutes?: number;
  graceMinutes?: number;
  isActive?: boolean;
  sortOrder?: number;
}

export interface StartRentalSessionInput {
  shopId: string;
  resourceId: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  plannedEndAt?: string | null;
  note?: string | null;
  performedBy?: string | null;
  /** Server clock (tests pass a fixed instant). */
  now?: Date;
}

export interface FinishRentalSessionInput {
  endedAt: string;
  durationMinutes: number;
  chargeSatang: number;
  performedBy?: string | null;
}

export interface CreateRentalBookingInput {
  shopId: string;
  resourceId: string;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  note?: string | null;
  createdBy?: string | null;
  /** Server clock (tests pass a fixed instant). */
  now?: Date;
}

export interface ListRentalBookingsOpts {
  /** When both fromISO and toISO are given, returns bookings overlapping the range. */
  fromISO?: string;
  toISO?: string;
  statuses?: RentalBookingStatus[];
  resourceId?: string;
  limit?: number;
}

export interface ListRentalSessionsOpts {
  status?: RentalSessionStatus;
  resourceId?: string;
  limit?: number;
}

export interface IRentalRepository {
  createResource(input: CreateRentalResourceInput): Promise<RentalResource>;
  updateResource(
    shopId: string,
    id: string,
    patch: UpdateRentalResourceInput,
  ): Promise<RentalResource>;
  findResourceById(shopId: string, id: string): Promise<RentalResource | null>;
  /** All resources (including inactive), for management. */
  listResourcesByShop(shopId: string): Promise<RentalResource[]>;
  /** Active resources only (board picker), sorted by sortOrder then name. */
  listActiveResources(shopId: string): Promise<RentalResource[]>;

  /**
   * Start a session atomically: verifies the resource belongs to the shop and
   * is active, then inserts only when no active session exists for it.
   */
  startSession(input: StartRentalSessionInput): Promise<RentalSession>;
  findSessionById(shopId: string, id: string): Promise<RentalSession | null>;
  /** Active sessions with the resource name/kind, oldest first. */
  listActiveSessions(shopId: string): Promise<RentalSessionView[]>;
  /** Ended but not yet settled (orderId null) sessions, oldest first. */
  listUnsettledSessions(shopId: string): Promise<RentalSessionView[]>;
  /** Newest-first sessions for board history / resource drill-down. */
  listSessionsByShop(
    shopId: string,
    opts?: ListRentalSessionsOpts,
  ): Promise<RentalSessionView[]>;

  /** Move the planned end later (active sessions only). */
  updatePlannedEnd(
    shopId: string,
    id: string,
    plannedEndAt: string,
  ): Promise<RentalSession>;
  /** Finish an active session with its charge snapshot. */
  finishSession(
    shopId: string,
    id: string,
    input: FinishRentalSessionInput,
  ): Promise<RentalSession>;
  /** Cancel an active (or ended-but-unsettled) session; no charge. */
  cancelSession(
    shopId: string,
    id: string,
    opts?: { endedAt?: string; performedBy?: string | null },
  ): Promise<RentalSession>;
  /** Link an order exactly once; null when another request already linked one. */
  attachOrder(
    shopId: string,
    id: string,
    orderId: string,
  ): Promise<RentalSession | null>;
  /** Undo `attachOrder` when a later settlement step failed. */
  detachOrder(shopId: string, id: string, orderId: string): Promise<void>;

  // --- Advance bookings ---

  /**
   * Insert a booking atomically: verifies the resource belongs to the shop and
   * is active, then rejects if the slot overlaps a live booking or an active
   * session on the same resource.
   */
  createBooking(input: CreateRentalBookingInput): Promise<RentalBooking>;
  findBookingById(shopId: string, id: string): Promise<RentalBooking | null>;
  /** Bookings with resource name/kind, newest start first. */
  listBookingsByShop(
    shopId: string,
    opts?: ListRentalBookingsOpts,
  ): Promise<RentalBookingView[]>;
  /** Bookings of one customer (member self-service), newest start first. */
  listBookingsByCustomer(
    shopId: string,
    customerId: string,
    opts?: ListRentalBookingsOpts,
  ): Promise<RentalBookingView[]>;
  /**
   * `booked` bookings starting in [fromISO, toISO) across all shops, for the
   * reminder cron. Includes resource name/kind, oldest start first.
   */
  listBookingsForReminder(
    fromISO: string,
    toISO: string,
  ): Promise<RentalBookingView[]>;
  /** Move a `booked` booking to cancelled / no_show (fails if already handled). */
  updateBookingStatus(
    shopId: string,
    id: string,
    status: Extract<RentalBookingStatus, "cancelled" | "no_show">,
    opts?: { updatedBy?: string | null },
  ): Promise<RentalBooking>;
  /** Link a started session to its booking; null when the booking was already handled. */
  attachBookingSession(
    shopId: string,
    id: string,
    sessionId: string,
    opts?: { updatedBy?: string | null },
  ): Promise<RentalBooking | null>;
}
