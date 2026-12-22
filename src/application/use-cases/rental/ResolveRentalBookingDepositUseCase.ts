import type { RentalBooking, RentalDepositResolution } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

const TERMINAL_STATUSES = ["cancelled", "rejected", "no_show", "expired"];

/** Shop records (or overrides) whether a paid deposit was refunded or forfeited. */
export class ResolveRentalBookingDepositUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    shopId: string;
    bookingId: string;
    resolution: RentalDepositResolution;
    performedBy?: string | null;
    now?: Date;
  }): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (
      booking.depositStatus !== "paid" ||
      !TERMINAL_STATUSES.includes(booking.status)
    ) {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.resolveBookingDeposit(
        input.shopId,
        booking.id,
        input.resolution,
        { updatedBy: input.performedBy ?? null, now: input.now },
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ไม่พบการจอง")) {
        throw new RentalServiceError("not_found", message);
      }
      if (message.includes("ไม่มีมัดจำ")) {
        throw new RentalServiceError("invalid_transition", message);
      }
      throw e;
    }
  }
}
