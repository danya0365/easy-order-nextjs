import type { RentalBooking, RentalDepositPaymentMethod } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface MarkRentalBookingDepositPaidInput {
  shopId: string;
  bookingId: string;
  method: RentalDepositPaymentMethod;
  performedBy?: string | null;
  now?: Date;
}

/** Shop confirms receipt of a pending booking's deposit (QR or cash at counter). */
export class MarkRentalBookingDepositPaidUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(
    input: MarkRentalBookingDepositPaidInput,
  ): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const booking = await this.rental.findBookingById(
      input.shopId,
      input.bookingId,
    );
    if (!booking) throw new RentalServiceError("not_found");
    if (booking.status !== "pending" || booking.depositStatus !== "unpaid") {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.markBookingDepositPaid(
        input.shopId,
        booking.id,
        {
          method: input.method,
          performedBy: input.performedBy ?? null,
          now: input.now,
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
  }
}
