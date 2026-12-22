import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface ConfirmRentalBookingInput {
  shopId: string;
  bookingId: string;
  performedBy?: string | null;
  now?: Date;
}

/** Shop approves a pending public booking (moves to `booked` if deposit is settled). */
export class ConfirmRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: ConfirmRentalBookingInput): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (!booking.approvalRequired) {
      throw new RentalServiceError("invalid_transition");
    }
    if (booking.status !== "pending") {
      if (booking.status === "booked" && booking.confirmedAt) return booking;
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.confirmBooking(input.shopId, booking.id, {
        performedBy: input.performedBy ?? null,
        now: input.now,
      });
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
  }
}
