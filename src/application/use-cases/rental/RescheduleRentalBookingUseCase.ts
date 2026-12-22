import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import {
  canRescheduleBooking,
  validateBookingWindow,
} from "@/src/domain/services/rental-booking";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface RescheduleRentalBookingInput {
  shopId: string;
  bookingId: string;
  startsAt: string;
  durationMinutes: number;
  performedBy?: string | null;
  now?: Date;
}

/** Shop moves a pending/booked reservation to a new time window. */
export class RescheduleRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: RescheduleRentalBookingInput): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    const now = input.now ?? new Date();
    if (!canRescheduleBooking(booking, now)) {
      throw new RentalServiceError("invalid_transition");
    }
    let window;
    try {
      window = validateBookingWindow({
        startsAt: input.startsAt,
        durationMinutes: input.durationMinutes,
        now,
      });
    } catch (e) {
      throw new RentalServiceError(
        "invalid_input",
        e instanceof Error ? e.message : undefined,
      );
    }
    let updated: RentalBooking;
    try {
      updated = await this.rental.rescheduleBooking(input.shopId, booking.id, {
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        durationMinutes: window.durationMinutes,
        updatedBy: input.performedBy ?? null,
        now,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ไม่พบการจอง")) {
        throw new RentalServiceError("not_found", message);
      }
      if (message.includes("ถูกดำเนินการ")) {
        throw new RentalServiceError("invalid_transition", message);
      }
      if (message.includes("ถูกจอง")) {
        throw new RentalServiceError("slot_taken", message);
      }
      if (message.includes("กำลังถูกใช้งาน")) {
        throw new RentalServiceError("slot_unavailable", message);
      }
      throw e;
    }
    // The old window is free now — let waiting customers know.
    await new NotifyWaitlistOnSlotFreeUseCase(
      this.rental,
      this.notifications,
    ).execute({
      shopId: booking.shopId,
      resourceId: booking.resourceId,
      startsAt: booking.startsAt,
      endsAt: booking.endsAt,
      now,
    });
    return updated;
  }
}
