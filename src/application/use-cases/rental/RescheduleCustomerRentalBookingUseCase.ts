import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import {
  canRescheduleBooking,
  validateBookingWindow,
} from "@/src/domain/services/rental-booking";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface RescheduleCustomerRentalBookingInput {
  slug: string;
  /** Member device token from the httpOnly cookie. */
  token: string | null;
  bookingId: string;
  startsAt: string;
  durationMinutes: number;
  /** Server clock (tests may pin it). */
  now?: Date;
}

/**
 * Customer self-service reschedule: identity comes ONLY from the member cookie
 * and the booking must belong to that customer and not have started yet.
 */
export class RescheduleCustomerRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(
    input: RescheduleCustomerRentalBookingInput,
  ): Promise<RentalBooking> {
    const shop = await this.shops.findBySlug(input.slug);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");
    if (!input.token) throw new RentalServiceError("forbidden");

    const found = await this.devices.findByToken(input.token);
    if (!found || found.customer.shopId !== shop.id) {
      throw new RentalServiceError("forbidden");
    }
    const booking = await this.rental.findBookingById(shop.id, input.bookingId);
    if (!booking || booking.customerId !== found.customer.id) {
      throw new RentalServiceError("not_found");
    }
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
      updated = await this.rental.rescheduleBooking(shop.id, booking.id, {
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        durationMinutes: window.durationMinutes,
        updatedBy: null,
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
