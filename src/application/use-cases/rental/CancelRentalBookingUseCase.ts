import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { resolveDepositOnTerminalStatus } from "@/src/domain/services/rental-booking";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface CancelRentalBookingInput {
  shopId: string;
  bookingId: string;
  status: "cancelled" | "no_show";
  performedBy?: string | null;
  now?: Date;
}

/** Cancel a booked reservation or mark it as a no-show (no charge). */
export class CancelRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: CancelRentalBookingInput): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (booking.status === "cancelled" && input.status === "cancelled") {
      return booking;
    }
    const allowedFrom: ("pending" | "booked")[] =
      input.status === "cancelled" ? ["pending", "booked"] : ["booked"];
    if (!allowedFrom.includes(booking.status as "pending" | "booked")) {
      throw new RentalServiceError("invalid_transition");
    }
    const now = input.now ?? new Date();
    const depositResolution = resolveDepositOnTerminalStatus({
      booking,
      status: input.status,
      actor: "shop",
      now,
    });
    let updated: RentalBooking;
    try {
      updated = await this.rental.updateBookingStatus(
        input.shopId,
        booking.id,
        input.status,
        {
          updatedBy: input.performedBy ?? null,
          allowedFrom,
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
    if (input.status === "cancelled") {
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
    }
    return updated;
  }
}
