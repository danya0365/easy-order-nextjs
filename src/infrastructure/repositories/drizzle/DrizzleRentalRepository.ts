import "server-only";

import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNull,
  inArray,
  lt,
  lte,
  isNotNull,
  or,
  sql,
} from "drizzle-orm";
import {
  ACTIVE_WAITLIST_STATUSES,
  BLOCKING_BOOKING_STATUSES,
  effectiveSessionEnd,
} from "@/src/domain/services/rental-booking";
import { db, schema } from "@/src/infrastructure/db/client";
import type {
  RentalBooking,
  RentalBookingStatus,
  RentalBookingView,
  RentalResource,
  RentalSession,
  RentalSessionView,
  RentalWaitlistEntry,
  RentalWaitlistStatus,
  RentalWaitlistView,
} from "@/src/domain/entities";
import type {
  CreateRentalBookingInput,
  CreateRentalResourceInput,
  CreateWaitlistEntryInput,
  FinishRentalSessionInput,
  IRentalRepository,
  ListRentalBookingsOpts,
  ListRentalSessionsOpts,
  ListWaitlistOpts,
  RescheduleRentalBookingInput,
  SlotConflictKind,
  StartRentalSessionInput,
  UpdateRentalResourceInput,
} from "@/src/application/repositories/IRentalRepository";

type ResourceRow = typeof schema.rentalResources.$inferSelect;
type SessionRow = typeof schema.rentalSessions.$inferSelect;
type BookingRow = typeof schema.rentalBookings.$inferSelect;
type WaitlistRow = typeof schema.rentalWaitlistEntries.$inferSelect;

function toResource(r: ResourceRow): RentalResource {
  return {
    id: r.id,
    shopId: r.shopId,
    name: r.name,
    kind: r.kind,
    hourlyRateSatang: r.hourlyRateSatang,
    overtimeRateSatang: r.overtimeRateSatang ?? null,
    billingUnitMinutes: r.billingUnitMinutes,
    minimumMinutes: r.minimumMinutes,
    graceMinutes: r.graceMinutes,
    isActive: r.isActive,
    sortOrder: r.sortOrder,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toSession(r: SessionRow): RentalSession {
  return {
    id: r.id,
    shopId: r.shopId,
    resourceId: r.resourceId,
    customerId: r.customerId ?? null,
    customerName: r.customerName ?? null,
    customerPhone: r.customerPhone ?? null,
    status: r.status,
    rateSnapshotSatang: r.rateSnapshotSatang,
    overtimeRateSnapshotSatang: r.overtimeRateSnapshotSatang ?? null,
    billingUnitMinutesSnapshot: r.billingUnitMinutesSnapshot,
    minimumMinutesSnapshot: r.minimumMinutesSnapshot,
    graceMinutesSnapshot: r.graceMinutesSnapshot,
    plannedEndAt: r.plannedEndAt ?? null,
    startedAt: r.startedAt,
    endedAt: r.endedAt ?? null,
    durationMinutes: r.durationMinutes ?? null,
    chargeSatang: r.chargeSatang ?? null,
    note: r.note ?? null,
    orderId: r.orderId ?? null,
    performedBy: r.performedBy ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toBooking(r: BookingRow): RentalBooking {
  return {
    id: r.id,
    shopId: r.shopId,
    resourceId: r.resourceId,
    customerId: r.customerId ?? null,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    durationMinutes: r.durationMinutes,
    status: r.status,
    note: r.note ?? null,
    approvalRequired: r.approvalRequired,
    confirmedAt: r.confirmedAt ?? null,
    depositSatang: r.depositSatang,
    depositStatus: r.depositStatus,
    depositPaidAt: r.depositPaidAt ?? null,
    depositPaymentMethod: r.depositPaymentMethod ?? null,
    depositResolution: r.depositResolution ?? null,
    depositResolvedAt: r.depositResolvedAt ?? null,
    paymentDueAt: r.paymentDueAt ?? null,
    rescheduleCount: r.rescheduleCount,
    sessionId: r.sessionId ?? null,
    createdBy: r.createdBy ?? null,
    updatedBy: r.updatedBy ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function toWaitlist(r: WaitlistRow): RentalWaitlistEntry {
  return {
    id: r.id,
    shopId: r.shopId,
    resourceId: r.resourceId,
    customerId: r.customerId ?? null,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    durationMinutes: r.durationMinutes,
    status: r.status,
    note: r.note ?? null,
    notifiedAt: r.notifiedAt ?? null,
    convertedBookingId: r.convertedBookingId ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function isUniqueViolation(e: unknown): boolean {
  const message = e instanceof Error ? e.message : String(e);
  return /UNIQUE constraint failed/i.test(message);
}

export class DrizzleRentalRepository implements IRentalRepository {
  async createResource(
    input: CreateRentalResourceInput,
  ): Promise<RentalResource> {
    const [r] = await db
      .insert(schema.rentalResources)
      .values({
        shopId: input.shopId,
        name: input.name,
        kind: input.kind ?? "ps5",
        hourlyRateSatang: input.hourlyRateSatang,
        overtimeRateSatang: input.overtimeRateSatang ?? null,
        billingUnitMinutes: input.billingUnitMinutes ?? 60,
        minimumMinutes: input.minimumMinutes ?? 60,
        graceMinutes: input.graceMinutes ?? 0,
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();
    return toResource(r);
  }

  async updateResource(
    shopId: string,
    id: string,
    patch: UpdateRentalResourceInput,
  ): Promise<RentalResource> {
    const [r] = await db
      .update(schema.rentalResources)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.hourlyRateSatang !== undefined
          ? { hourlyRateSatang: patch.hourlyRateSatang }
          : {}),
        ...(patch.overtimeRateSatang !== undefined
          ? { overtimeRateSatang: patch.overtimeRateSatang }
          : {}),
        ...(patch.billingUnitMinutes !== undefined
          ? { billingUnitMinutes: patch.billingUnitMinutes }
          : {}),
        ...(patch.minimumMinutes !== undefined
          ? { minimumMinutes: patch.minimumMinutes }
          : {}),
        ...(patch.graceMinutes !== undefined
          ? { graceMinutes: patch.graceMinutes }
          : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.rentalResources.shopId, shopId),
          eq(schema.rentalResources.id, id),
        ),
      )
      .returning();
    if (!r) throw new Error("ไม่พบเครื่องให้เช่า");
    return toResource(r);
  }

  async findResourceById(
    shopId: string,
    id: string,
  ): Promise<RentalResource | null> {
    const r = await db.query.rentalResources.findFirst({
      where: and(
        eq(schema.rentalResources.shopId, shopId),
        eq(schema.rentalResources.id, id),
      ),
    });
    return r ? toResource(r) : null;
  }

  async listResourcesByShop(shopId: string): Promise<RentalResource[]> {
    const rows = await db
      .select()
      .from(schema.rentalResources)
      .where(eq(schema.rentalResources.shopId, shopId))
      .orderBy(
        asc(schema.rentalResources.sortOrder),
        asc(schema.rentalResources.name),
        asc(schema.rentalResources.id),
      );
    return rows.map(toResource);
  }

  async listActiveResources(shopId: string): Promise<RentalResource[]> {
    const rows = await db
      .select()
      .from(schema.rentalResources)
      .where(
        and(
          eq(schema.rentalResources.shopId, shopId),
          eq(schema.rentalResources.isActive, true),
        ),
      )
      .orderBy(
        asc(schema.rentalResources.sortOrder),
        asc(schema.rentalResources.name),
        asc(schema.rentalResources.id),
      );
    return rows.map(toResource);
  }

  async startSession(input: StartRentalSessionInput): Promise<RentalSession> {
    const now = input.now ?? new Date();
    const startedAt = now.toISOString();
    try {
      return await db.transaction(async (tx) => {
        const [resource] = await tx
          .select()
          .from(schema.rentalResources)
          .where(
            and(
              eq(schema.rentalResources.shopId, input.shopId),
              eq(schema.rentalResources.id, input.resourceId),
            ),
          )
          .limit(1);
        if (!resource) throw new Error("ไม่พบเครื่องให้เช่า");
        if (!resource.isActive) throw new Error("เครื่องนี้ปิดให้บริการอยู่");

        const [existing] = await tx
          .select({ id: schema.rentalSessions.id })
          .from(schema.rentalSessions)
          .where(
            and(
              eq(schema.rentalSessions.shopId, input.shopId),
              eq(schema.rentalSessions.resourceId, input.resourceId),
              eq(schema.rentalSessions.status, "active"),
            ),
          )
          .limit(1);
        if (existing) throw new Error("เครื่องนี้กำลังถูกใช้งานอยู่");

        const [row] = await tx
          .insert(schema.rentalSessions)
          .values({
            shopId: input.shopId,
            resourceId: resource.id,
            customerId: input.customerId ?? null,
            customerName: input.customerName ?? null,
            customerPhone: input.customerPhone ?? null,
            status: "active",
            rateSnapshotSatang: resource.hourlyRateSatang,
            overtimeRateSnapshotSatang: resource.overtimeRateSatang ?? null,
            billingUnitMinutesSnapshot: resource.billingUnitMinutes,
            minimumMinutesSnapshot: resource.minimumMinutes,
            graceMinutesSnapshot: resource.graceMinutes,
            plannedEndAt: input.plannedEndAt ?? null,
            startedAt,
            note: input.note ?? null,
            performedBy: input.performedBy ?? null,
          })
          .returning();
        return toSession(row);
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new Error("เครื่องนี้กำลังถูกใช้งานอยู่");
      throw e;
    }
  }

  async findSessionById(
    shopId: string,
    id: string,
  ): Promise<RentalSession | null> {
    const r = await db.query.rentalSessions.findFirst({
      where: and(
        eq(schema.rentalSessions.shopId, shopId),
        eq(schema.rentalSessions.id, id),
      ),
    });
    return r ? toSession(r) : null;
  }

  private async listViews(
    shopId: string,
    where: ReturnType<typeof and>,
    orderBy: ReturnType<typeof asc> | ReturnType<typeof desc>,
    limit: number,
  ): Promise<RentalSessionView[]> {
    const rows = await db
      .select({
        session: schema.rentalSessions,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalSessions)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalSessions.resourceId, schema.rentalResources.id),
      )
      .where(where)
      .orderBy(orderBy)
      .limit(limit);
    return rows.map((r) => ({
      ...toSession(r.session),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async listActiveSessions(shopId: string): Promise<RentalSessionView[]> {
    return this.listViews(
      shopId,
      and(
        eq(schema.rentalSessions.shopId, shopId),
        eq(schema.rentalSessions.status, "active"),
      ),
      asc(schema.rentalSessions.startedAt),
      200,
    );
  }

  async listUnsettledSessions(shopId: string): Promise<RentalSessionView[]> {
    return this.listViews(
      shopId,
      and(
        eq(schema.rentalSessions.shopId, shopId),
        eq(schema.rentalSessions.status, "ended"),
        isNull(schema.rentalSessions.orderId),
      ),
      asc(schema.rentalSessions.endedAt),
      200,
    );
  }

  async listSessionsByShop(
    shopId: string,
    opts: ListRentalSessionsOpts = {},
  ): Promise<RentalSessionView[]> {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
    return this.listViews(
      shopId,
      and(
        eq(schema.rentalSessions.shopId, shopId),
        ...(opts.status
          ? [eq(schema.rentalSessions.status, opts.status)]
          : []),
        ...(opts.resourceId
          ? [eq(schema.rentalSessions.resourceId, opts.resourceId)]
          : []),
      ),
      desc(schema.rentalSessions.startedAt),
      limit,
    );
  }

  async updatePlannedEnd(
    shopId: string,
    id: string,
    plannedEndAt: string,
  ): Promise<RentalSession> {
    const [r] = await db
      .update(schema.rentalSessions)
      .set({ plannedEndAt, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(schema.rentalSessions.shopId, shopId),
          eq(schema.rentalSessions.id, id),
          eq(schema.rentalSessions.status, "active"),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findSessionById(shopId, id);
      if (!existing) throw new Error("ไม่พบเซสชันเช่า");
      throw new Error("ขยายเวลาได้เฉพาะเซสชันที่กำลังใช้งาน");
    }
    return toSession(r);
  }

  async finishSession(
    shopId: string,
    id: string,
    input: FinishRentalSessionInput,
  ): Promise<RentalSession> {
    const [r] = await db
      .update(schema.rentalSessions)
      .set({
        status: "ended",
        endedAt: input.endedAt,
        durationMinutes: input.durationMinutes,
        chargeSatang: input.chargeSatang,
        ...(input.performedBy !== undefined
          ? { performedBy: input.performedBy }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.rentalSessions.shopId, shopId),
          eq(schema.rentalSessions.id, id),
          eq(schema.rentalSessions.status, "active"),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findSessionById(shopId, id);
      if (!existing) throw new Error("ไม่พบเซสชันเช่า");
      throw new Error("เซสชันนี้ไม่ได้กำลังใช้งาน");
    }
    return toSession(r);
  }

  async cancelSession(
    shopId: string,
    id: string,
    opts: { endedAt?: string; performedBy?: string | null } = {},
  ): Promise<RentalSession> {
    const endedAt = opts.endedAt ?? new Date().toISOString();
    const [r] = await db
      .update(schema.rentalSessions)
      .set({
        status: "cancelled",
        endedAt,
        durationMinutes: 0,
        chargeSatang: 0,
        ...(opts.performedBy !== undefined
          ? { performedBy: opts.performedBy }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.rentalSessions.shopId, shopId),
          eq(schema.rentalSessions.id, id),
          inArray(schema.rentalSessions.status, ["active", "ended"]),
          isNull(schema.rentalSessions.orderId),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findSessionById(shopId, id);
      if (!existing) throw new Error("ไม่พบเซสชันเช่า");
      if (existing.orderId) throw new Error("เซสชันนี้ชำระเงินแล้ว");
      throw new Error("ยกเลิกเซสชันนี้ไม่ได้");
    }
    return toSession(r);
  }

  async attachOrder(
    shopId: string,
    id: string,
    orderId: string,
  ): Promise<RentalSession | null> {
    const [r] = await db
      .update(schema.rentalSessions)
      .set({ orderId, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(schema.rentalSessions.shopId, shopId),
          eq(schema.rentalSessions.id, id),
          eq(schema.rentalSessions.status, "ended"),
          isNull(schema.rentalSessions.orderId),
        ),
      )
      .returning();
    return r ? toSession(r) : null;
  }

  async detachOrder(
    shopId: string,
    id: string,
    orderId: string,
  ): Promise<void> {
    await db
      .update(schema.rentalSessions)
      .set({ orderId: null, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(schema.rentalSessions.shopId, shopId),
          eq(schema.rentalSessions.id, id),
          eq(schema.rentalSessions.orderId, orderId),
        ),
      );
  }

  async createBooking(input: CreateRentalBookingInput): Promise<RentalBooking> {
    const startMs = Date.parse(input.startsAt);
    const endMs = Date.parse(input.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new Error("เวลาที่จองไม่ถูกต้อง");
    }
    return db.transaction(async (tx) => {
      const [resource] = await tx
        .select()
        .from(schema.rentalResources)
        .where(
          and(
            eq(schema.rentalResources.shopId, input.shopId),
            eq(schema.rentalResources.id, input.resourceId),
          ),
        )
        .limit(1);
      if (!resource) throw new Error("ไม่พบเครื่องให้เช่า");
      if (!resource.isActive) throw new Error("เครื่องนี้ปิดให้บริการอยู่");

      const [overlappingBooking] = await tx
        .select({ id: schema.rentalBookings.id })
        .from(schema.rentalBookings)
        .where(
          and(
            eq(schema.rentalBookings.shopId, input.shopId),
            eq(schema.rentalBookings.resourceId, input.resourceId),
            inArray(schema.rentalBookings.status, [
              ...BLOCKING_BOOKING_STATUSES,
            ]),
            lt(schema.rentalBookings.startsAt, input.endsAt),
            gt(schema.rentalBookings.endsAt, input.startsAt),
          ),
        )
        .limit(1);
      if (overlappingBooking) throw new Error("ช่วงเวลานี้ถูกจองแล้ว");

      const [activeSession] = await tx
        .select()
        .from(schema.rentalSessions)
        .where(
          and(
            eq(schema.rentalSessions.shopId, input.shopId),
            eq(schema.rentalSessions.resourceId, input.resourceId),
            eq(schema.rentalSessions.status, "active"),
          ),
        )
        .limit(1);
      if (activeSession) {
        const sessionStart = Date.parse(activeSession.startedAt);
        const sessionEnd = effectiveSessionEnd(
          activeSession,
          input.now ?? new Date(),
        );
        if (sessionStart < endMs && startMs < sessionEnd) {
          throw new Error("เครื่องนี้กำลังถูกใช้งานในช่วงเวลานี้");
        }
      }

      const [row] = await tx
        .insert(schema.rentalBookings)
        .values({
          shopId: input.shopId,
          resourceId: input.resourceId,
          customerId: input.customerId ?? null,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          durationMinutes: input.durationMinutes,
          status: input.status ?? "booked",
          note: input.note ?? null,
          approvalRequired: input.approvalRequired ?? false,
          depositSatang: input.depositSatang ?? 0,
          depositStatus: input.depositStatus ?? "none",
          paymentDueAt: input.paymentDueAt ?? null,
          createdBy: input.createdBy ?? null,
        })
        .returning();
      return toBooking(row);
    });
  }

  async findBookingById(
    shopId: string,
    id: string,
  ): Promise<RentalBooking | null> {
    const r = await db.query.rentalBookings.findFirst({
      where: and(
        eq(schema.rentalBookings.shopId, shopId),
        eq(schema.rentalBookings.id, id),
      ),
    });
    return r ? toBooking(r) : null;
  }

  async listBookingsByShop(
    shopId: string,
    opts: ListRentalBookingsOpts = {},
  ): Promise<RentalBookingView[]> {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 200));
    const conditions = [eq(schema.rentalBookings.shopId, shopId)];
    if (opts.resourceId) {
      conditions.push(eq(schema.rentalBookings.resourceId, opts.resourceId));
    }
    if (opts.statuses && opts.statuses.length > 0) {
      conditions.push(inArray(schema.rentalBookings.status, opts.statuses));
    }
    if (opts.fromISO && opts.toISO) {
      conditions.push(
        lt(schema.rentalBookings.startsAt, opts.toISO),
        gt(schema.rentalBookings.endsAt, opts.fromISO),
      );
    }
    const rows = await db
      .select({
        booking: schema.rentalBookings,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalBookings)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalBookings.resourceId, schema.rentalResources.id),
      )
      .where(and(...conditions))
      .orderBy(desc(schema.rentalBookings.startsAt))
      .limit(limit);
    return rows.map((r) => ({
      ...toBooking(r.booking),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async listBookingsByCustomer(
    shopId: string,
    customerId: string,
    opts: ListRentalBookingsOpts = {},
  ): Promise<RentalBookingView[]> {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
    const conditions = [
      eq(schema.rentalBookings.shopId, shopId),
      eq(schema.rentalBookings.customerId, customerId),
    ];
    if (opts.statuses && opts.statuses.length > 0) {
      conditions.push(inArray(schema.rentalBookings.status, opts.statuses));
    }
    const rows = await db
      .select({
        booking: schema.rentalBookings,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalBookings)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalBookings.resourceId, schema.rentalResources.id),
      )
      .where(and(...conditions))
      .orderBy(desc(schema.rentalBookings.startsAt))
      .limit(limit);
    return rows.map((r) => ({
      ...toBooking(r.booking),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async listBookingsForReminder(
    fromISO: string,
    toISO: string,
  ): Promise<RentalBookingView[]> {
    const rows = await db
      .select({
        booking: schema.rentalBookings,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalBookings)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalBookings.resourceId, schema.rentalResources.id),
      )
      .where(
        and(
          eq(schema.rentalBookings.status, "booked"),
          gte(schema.rentalBookings.startsAt, fromISO),
          lt(schema.rentalBookings.startsAt, toISO),
        ),
      )
      .orderBy(asc(schema.rentalBookings.startsAt))
      .limit(500);
    return rows.map((r) => ({
      ...toBooking(r.booking),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async updateBookingStatus(
    shopId: string,
    id: string,
    status: "cancelled" | "no_show" | "rejected" | "expired",
    opts: {
      updatedBy?: string | null;
      allowedFrom?: RentalBookingStatus[];
      depositResolution?: "refunded" | "forfeited" | null;
      depositResolvedAt?: string | null;
    } = {},
  ): Promise<RentalBooking> {
    const allowedFrom = opts.allowedFrom ?? ["booked"];
    const nowISO = new Date().toISOString();
    const [r] = await db
      .update(schema.rentalBookings)
      .set({
        status,
        updatedBy: opts.updatedBy ?? null,
        updatedAt: nowISO,
        ...(opts.depositResolution
          ? {
              depositResolution: opts.depositResolution,
              depositResolvedAt: opts.depositResolvedAt ?? nowISO,
            }
          : {}),
      })
      .where(
        and(
          eq(schema.rentalBookings.shopId, shopId),
          eq(schema.rentalBookings.id, id),
          inArray(schema.rentalBookings.status, allowedFrom),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findBookingById(shopId, id);
      if (!existing) throw new Error("ไม่พบการจอง");
      throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
    }
    return toBooking(r);
  }

  async resolveBookingDeposit(
    shopId: string,
    id: string,
    resolution: "refunded" | "forfeited",
    opts: { updatedBy?: string | null; now?: Date } = {},
  ): Promise<RentalBooking> {
    const nowISO = (opts.now ?? new Date()).toISOString();
    const [r] = await db
      .update(schema.rentalBookings)
      .set({
        depositResolution: resolution,
        depositResolvedAt: nowISO,
        updatedBy: opts.updatedBy ?? null,
        updatedAt: nowISO,
      })
      .where(
        and(
          eq(schema.rentalBookings.shopId, shopId),
          eq(schema.rentalBookings.id, id),
          eq(schema.rentalBookings.depositStatus, "paid"),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findBookingById(shopId, id);
      if (!existing) throw new Error("ไม่พบการจอง");
      throw new Error("การจองนี้ไม่มีมัดจำที่ต้องคืนหรือยึด");
    }
    return toBooking(r);
  }

  async rescheduleBooking(
    shopId: string,
    id: string,
    input: RescheduleRentalBookingInput,
  ): Promise<RentalBooking> {
    const startMs = Date.parse(input.startsAt);
    const endMs = Date.parse(input.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new Error("เวลาที่จองไม่ถูกต้อง");
    }
    return db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(schema.rentalBookings)
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
          ),
        )
        .limit(1);
      if (!booking) throw new Error("ไม่พบการจอง");
      if (booking.status !== "pending" && booking.status !== "booked") {
        throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      }

      const overlaps = await tx
        .select({ id: schema.rentalBookings.id })
        .from(schema.rentalBookings)
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.resourceId, booking.resourceId),
            inArray(schema.rentalBookings.status, [
              ...BLOCKING_BOOKING_STATUSES,
            ]),
            lt(schema.rentalBookings.startsAt, input.endsAt),
            gt(schema.rentalBookings.endsAt, input.startsAt),
          ),
        );
      if (overlaps.some((o) => o.id !== booking.id)) {
        throw new Error("ช่วงเวลานี้ถูกจองแล้ว");
      }

      const [activeSession] = await tx
        .select()
        .from(schema.rentalSessions)
        .where(
          and(
            eq(schema.rentalSessions.shopId, shopId),
            eq(schema.rentalSessions.resourceId, booking.resourceId),
            eq(schema.rentalSessions.status, "active"),
          ),
        )
        .limit(1);
      if (activeSession) {
        const sessionStart = Date.parse(activeSession.startedAt);
        const sessionEnd = effectiveSessionEnd(
          activeSession,
          input.now ?? new Date(),
        );
        if (sessionStart < endMs && startMs < sessionEnd) {
          throw new Error("เครื่องนี้กำลังถูกใช้งานในช่วงเวลานี้");
        }
      }

      const nowISO = (input.now ?? new Date()).toISOString();
      const [updated] = await tx
        .update(schema.rentalBookings)
        .set({
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          durationMinutes: input.durationMinutes,
          rescheduleCount: booking.rescheduleCount + 1,
          updatedBy: input.updatedBy ?? null,
          updatedAt: nowISO,
        })
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
            inArray(schema.rentalBookings.status, ["pending", "booked"]),
          ),
        )
        .returning();
      if (!updated) throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      return toBooking(updated);
    });
  }

  async attachBookingSession(
    shopId: string,
    id: string,
    sessionId: string,
    opts: { updatedBy?: string | null } = {},
  ): Promise<RentalBooking | null> {
    const [r] = await db
      .update(schema.rentalBookings)
      .set({
        status: "seated",
        sessionId,
        updatedBy: opts.updatedBy ?? null,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.rentalBookings.shopId, shopId),
          eq(schema.rentalBookings.id, id),
          eq(schema.rentalBookings.status, "booked"),
        ),
      )
      .returning();
    return r ? toBooking(r) : null;
  }

  async confirmBooking(
    shopId: string,
    id: string,
    opts: { performedBy?: string | null; now?: Date } = {},
  ): Promise<RentalBooking> {
    const nowISO = (opts.now ?? new Date()).toISOString();
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.rentalBookings)
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
          ),
        )
        .limit(1);
      if (!row) throw new Error("ไม่พบการจอง");
      if (row.status !== "pending") {
        throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      }
      if (row.confirmedAt) return toBooking(row);
      const nextStatus =
        row.depositStatus === "unpaid" ? "pending" : "booked";
      const [updated] = await tx
        .update(schema.rentalBookings)
        .set({
          confirmedAt: nowISO,
          status: nextStatus,
          updatedBy: opts.performedBy ?? null,
          updatedAt: nowISO,
        })
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
            eq(schema.rentalBookings.status, "pending"),
            isNull(schema.rentalBookings.confirmedAt),
          ),
        )
        .returning();
      if (!updated) throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      return toBooking(updated);
    });
  }

  async markBookingDepositPaid(
    shopId: string,
    id: string,
    opts: {
      method: "promptpay_qr" | "cash";
      performedBy?: string | null;
      now?: Date;
    },
  ): Promise<RentalBooking> {
    const nowISO = (opts.now ?? new Date()).toISOString();
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(schema.rentalBookings)
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
          ),
        )
        .limit(1);
      if (!row) throw new Error("ไม่พบการจอง");
      if (row.status !== "pending" || row.depositStatus !== "unpaid") {
        throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      }
      const nextStatus =
        !row.approvalRequired || row.confirmedAt ? "booked" : "pending";
      const [updated] = await tx
        .update(schema.rentalBookings)
        .set({
          depositStatus: "paid",
          depositPaidAt: nowISO,
          depositPaymentMethod: opts.method,
          paymentDueAt: null,
          status: nextStatus,
          updatedBy: opts.performedBy ?? null,
          updatedAt: nowISO,
        })
        .where(
          and(
            eq(schema.rentalBookings.shopId, shopId),
            eq(schema.rentalBookings.id, id),
            eq(schema.rentalBookings.status, "pending"),
            eq(schema.rentalBookings.depositStatus, "unpaid"),
          ),
        )
        .returning();
      if (!updated) throw new Error("การจองนี้ถูกดำเนินการไปแล้ว");
      return toBooking(updated);
    });
  }

  async listBookingsForExpiry(nowISO: string): Promise<RentalBookingView[]> {
    const rows = await db
      .select({
        booking: schema.rentalBookings,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalBookings)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalBookings.resourceId, schema.rentalResources.id),
      )
      .where(
        and(
          eq(schema.rentalBookings.status, "pending"),
          or(
            and(
              isNotNull(schema.rentalBookings.paymentDueAt),
              lte(schema.rentalBookings.paymentDueAt, nowISO),
            ),
            lte(schema.rentalBookings.startsAt, nowISO),
          ),
        ),
      )
      .orderBy(asc(schema.rentalBookings.startsAt))
      .limit(500);
    return rows.map((r) => ({
      ...toBooking(r.booking),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async findSlotConflict(input: {
    shopId: string;
    resourceId: string;
    startsAt: string;
    endsAt: string;
    now?: Date;
  }): Promise<SlotConflictKind | null> {
    const startMs = Date.parse(input.startsAt);
    const endMs = Date.parse(input.endsAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
    const [overlappingBooking] = await db
      .select({ id: schema.rentalBookings.id })
      .from(schema.rentalBookings)
      .where(
        and(
          eq(schema.rentalBookings.shopId, input.shopId),
          eq(schema.rentalBookings.resourceId, input.resourceId),
          inArray(schema.rentalBookings.status, [...BLOCKING_BOOKING_STATUSES]),
          lt(schema.rentalBookings.startsAt, input.endsAt),
          gt(schema.rentalBookings.endsAt, input.startsAt),
        ),
      )
      .limit(1);
    if (overlappingBooking) return "booking";

    const [activeSession] = await db
      .select()
      .from(schema.rentalSessions)
      .where(
        and(
          eq(schema.rentalSessions.shopId, input.shopId),
          eq(schema.rentalSessions.resourceId, input.resourceId),
          eq(schema.rentalSessions.status, "active"),
        ),
      )
      .limit(1);
    if (activeSession) {
      const sessionStart = Date.parse(activeSession.startedAt);
      const sessionEnd = effectiveSessionEnd(
        activeSession,
        input.now ?? new Date(),
      );
      if (sessionStart < endMs && startMs < sessionEnd) return "session";
    }
    return null;
  }

  // --- Waitlist ---

  async createWaitlistEntry(
    input: CreateWaitlistEntryInput,
  ): Promise<RentalWaitlistEntry> {
    return db.transaction(async (tx) => {
      const [resource] = await tx
        .select()
        .from(schema.rentalResources)
        .where(
          and(
            eq(schema.rentalResources.shopId, input.shopId),
            eq(schema.rentalResources.id, input.resourceId),
          ),
        )
        .limit(1);
      if (!resource) throw new Error("ไม่พบเครื่องให้เช่า");
      if (!resource.isActive) throw new Error("เครื่องนี้ปิดให้บริการอยู่");
      const [row] = await tx
        .insert(schema.rentalWaitlistEntries)
        .values({
          shopId: input.shopId,
          resourceId: input.resourceId,
          customerId: input.customerId ?? null,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          durationMinutes: input.durationMinutes,
          note: input.note ?? null,
        })
        .returning();
      return toWaitlist(row);
    });
  }

  async findWaitlistEntryById(
    shopId: string,
    id: string,
  ): Promise<RentalWaitlistEntry | null> {
    const r = await db.query.rentalWaitlistEntries.findFirst({
      where: and(
        eq(schema.rentalWaitlistEntries.shopId, shopId),
        eq(schema.rentalWaitlistEntries.id, id),
      ),
    });
    return r ? toWaitlist(r) : null;
  }

  async findActiveWaitlistDuplicate(
    shopId: string,
    resourceId: string,
    customerPhone: string,
    startsAt: string,
  ): Promise<RentalWaitlistEntry | null> {
    const r = await db.query.rentalWaitlistEntries.findFirst({
      where: and(
        eq(schema.rentalWaitlistEntries.shopId, shopId),
        eq(schema.rentalWaitlistEntries.resourceId, resourceId),
        eq(schema.rentalWaitlistEntries.customerPhone, customerPhone),
        eq(schema.rentalWaitlistEntries.startsAt, startsAt),
        inArray(schema.rentalWaitlistEntries.status, [
          ...ACTIVE_WAITLIST_STATUSES,
        ]),
      ),
    });
    return r ? toWaitlist(r) : null;
  }

  private async listWaitlistViews(
    where: ReturnType<typeof and>,
    limit: number,
  ): Promise<RentalWaitlistView[]> {
    const rows = await db
      .select({
        entry: schema.rentalWaitlistEntries,
        resourceName: schema.rentalResources.name,
        resourceKind: schema.rentalResources.kind,
      })
      .from(schema.rentalWaitlistEntries)
      .innerJoin(
        schema.rentalResources,
        eq(schema.rentalWaitlistEntries.resourceId, schema.rentalResources.id),
      )
      .where(where)
      .orderBy(asc(schema.rentalWaitlistEntries.startsAt))
      .limit(limit);
    return rows.map((r) => ({
      ...toWaitlist(r.entry),
      resourceName: r.resourceName,
      resourceKind: r.resourceKind,
    }));
  }

  async listWaitlistByShop(
    shopId: string,
    opts: ListWaitlistOpts = {},
  ): Promise<RentalWaitlistView[]> {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 200));
    return this.listWaitlistViews(
      and(
        eq(schema.rentalWaitlistEntries.shopId, shopId),
        ...(opts.statuses && opts.statuses.length > 0
          ? [inArray(schema.rentalWaitlistEntries.status, opts.statuses)]
          : []),
      ),
      limit,
    );
  }

  async listWaitlistByCustomer(
    shopId: string,
    customerId: string,
    opts: ListWaitlistOpts = {},
  ): Promise<RentalWaitlistView[]> {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 100));
    return this.listWaitlistViews(
      and(
        eq(schema.rentalWaitlistEntries.shopId, shopId),
        eq(schema.rentalWaitlistEntries.customerId, customerId),
        ...(opts.statuses && opts.statuses.length > 0
          ? [inArray(schema.rentalWaitlistEntries.status, opts.statuses)]
          : []),
      ),
      limit,
    );
  }

  async updateWaitlistStatus(
    shopId: string,
    id: string,
    status: RentalWaitlistStatus,
    opts: {
      notifiedAt?: string | null;
      convertedBookingId?: string | null;
      allowedFrom?: RentalWaitlistStatus[];
    } = {},
  ): Promise<RentalWaitlistEntry> {
    const allowedFrom = opts.allowedFrom ?? [...ACTIVE_WAITLIST_STATUSES];
    const [r] = await db
      .update(schema.rentalWaitlistEntries)
      .set({
        status,
        ...(opts.notifiedAt !== undefined
          ? { notifiedAt: opts.notifiedAt }
          : {}),
        ...(opts.convertedBookingId !== undefined
          ? { convertedBookingId: opts.convertedBookingId }
          : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(schema.rentalWaitlistEntries.shopId, shopId),
          eq(schema.rentalWaitlistEntries.id, id),
          inArray(schema.rentalWaitlistEntries.status, allowedFrom),
        ),
      )
      .returning();
    if (!r) {
      const existing = await this.findWaitlistEntryById(shopId, id);
      if (!existing) throw new Error("ไม่พบคิวรอ");
      throw new Error("คิวรอนี้ถูกดำเนินการไปแล้ว");
    }
    return toWaitlist(r);
  }

  async expireWaitlistBefore(cutoffISO: string): Promise<number> {
    const rows = await db
      .update(schema.rentalWaitlistEntries)
      .set({ status: "expired", updatedAt: new Date().toISOString() })
      .where(
        and(
          inArray(schema.rentalWaitlistEntries.status, [
            ...ACTIVE_WAITLIST_STATUSES,
          ]),
          lte(schema.rentalWaitlistEntries.endsAt, cutoffISO),
        ),
      )
      .returning({ id: schema.rentalWaitlistEntries.id });
    return rows.length;
  }

  async listWaitlistForSlot(
    shopId: string,
    resourceId: string,
    startsAt: string,
    endsAt: string,
  ): Promise<RentalWaitlistView[]> {
    return this.listWaitlistViews(
      and(
        eq(schema.rentalWaitlistEntries.shopId, shopId),
        eq(schema.rentalWaitlistEntries.resourceId, resourceId),
        eq(schema.rentalWaitlistEntries.status, "waiting"),
        lt(schema.rentalWaitlistEntries.startsAt, endsAt),
        gt(schema.rentalWaitlistEntries.endsAt, startsAt),
      ),
      50,
    );
  }

  async listNoShowCountsByPhone(
    shopId: string,
    sinceISO: string,
  ): Promise<Record<string, number>> {
    const rows = await db
      .select({
        phone: schema.rentalBookings.customerPhone,
        count: sql<number>`count(*)`,
      })
      .from(schema.rentalBookings)
      .where(
        and(
          eq(schema.rentalBookings.shopId, shopId),
          eq(schema.rentalBookings.status, "no_show"),
          gte(schema.rentalBookings.startsAt, sinceISO),
        ),
      )
      .groupBy(schema.rentalBookings.customerPhone);
    const out: Record<string, number> = {};
    for (const r of rows) out[r.phone] = Number(r.count);
    return out;
  }
}
