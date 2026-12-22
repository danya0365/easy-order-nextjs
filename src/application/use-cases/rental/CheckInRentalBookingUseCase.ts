import type { RentalBooking, RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface CheckInRentalBookingInput {
  shopId: string;
  bookingId: string;
  performedBy?: string | null;
  now?: Date;
}

/**
 * Check a booked customer in: start a live rental session for the booking's
 * resource/customer and mark the booking `seated` with its sessionId.
 */
export class CheckInRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(
    input: CheckInRentalBookingInput,
  ): Promise<{ booking: RentalBooking; session: RentalSession }> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (booking.status !== "booked") {
      throw new RentalServiceError("invalid_transition");
    }

    const resource = await this.rental.findResourceById(
      input.shopId,
      booking.resourceId,
    );
    if (!resource) throw new RentalServiceError("not_found");
    if (!resource.isActive) throw new RentalServiceError("resource_inactive");

    const now = input.now ?? new Date();
    const endsMs = Date.parse(booking.endsAt);
    const plannedEndAt =
      endsMs > now.getTime()
        ? booking.endsAt
        : new Date(now.getTime() + booking.durationMinutes * 60_000).toISOString();

    let session: RentalSession;
    try {
      session = await this.rental.startSession({
        shopId: input.shopId,
        resourceId: booking.resourceId,
        customerId: booking.customerId,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        plannedEndAt,
        note: booking.note ?? `จองล่วงหน้า ${booking.startsAt}`,
        performedBy: input.performedBy ?? null,
        now,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("กำลังถูกใช้งาน")) {
        throw new RentalServiceError("resource_busy", message);
      }
      if (message.includes("ปิดให้บริการ")) {
        throw new RentalServiceError("resource_inactive", message);
      }
      if (message.includes("ไม่พบเครื่อง")) {
        throw new RentalServiceError("not_found", message);
      }
      throw e;
    }

    const attached = await this.rental.attachBookingSession(
      input.shopId,
      booking.id,
      session.id,
      { updatedBy: input.performedBy ?? null },
    );
    if (!attached) {
      // Someone else handled the booking first — roll back the started session.
      await this.rental
        .cancelSession(input.shopId, session.id, {
          performedBy: input.performedBy ?? null,
          endedAt: now.toISOString(),
        })
        .catch(() => {});
      throw new RentalServiceError("invalid_transition");
    }
    return { booking: attached, session };
  }
}
