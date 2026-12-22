import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import {
  canCustomerCancelBooking,
  resolveDepositOnTerminalStatus,
} from "@/src/domain/services/rental-booking";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface CancelCustomerRentalBookingInput {
  slug: string;
  /** Member device token from the httpOnly cookie. */
  token: string | null;
  bookingId: string;
  /** Server clock (tests may pin it). */
  now?: Date;
}

/**
 * Customer self-service cancel: identity comes ONLY from the member cookie, the
 * booking must belong to that customer, still be `booked`, and not have started.
 */
export class CancelCustomerRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: CancelCustomerRentalBookingInput): Promise<RentalBooking> {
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
    if (!canCustomerCancelBooking(booking, now)) {
      throw new RentalServiceError("invalid_transition");
    }
    const depositResolution = resolveDepositOnTerminalStatus({
      booking,
      status: "cancelled",
      actor: "customer",
      now,
    });

    let updated: RentalBooking;
    try {
      updated = await this.rental.updateBookingStatus(
        shop.id,
        booking.id,
        "cancelled",
        {
          updatedBy: null,
          allowedFrom: ["pending", "booked"],
          depositResolution,
          depositResolvedAt: depositResolution ? now.toISOString() : null,
        },
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ไม่พบการจอง")) {
        throw new RentalServiceError("not_found", message);
      }
      if (message.includes("ถูกดำเนินการ")) {
        throw new RentalServiceError("invalid_transition", message);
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
