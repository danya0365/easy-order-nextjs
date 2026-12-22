import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface RejectRentalBookingInput {
  shopId: string;
  bookingId: string;
  performedBy?: string | null;
}

/** Shop declines a pending public booking. */
export class RejectRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: RejectRentalBookingInput): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (booking.status === "rejected") return booking;
    if (booking.status !== "pending") {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.updateBookingStatus(
        input.shopId,
        booking.id,
        "rejected",
        { updatedBy: input.performedBy ?? null, allowedFrom: ["pending"] },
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
  }
}
