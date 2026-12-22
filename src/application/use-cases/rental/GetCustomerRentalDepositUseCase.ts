import type { RentalBooking, Shop } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

/**
 * Validate that the member device owns an unpaid pending booking at this shop
 * and return the shop + booking so the presentation layer can render its QR.
 */
export class GetCustomerRentalDepositUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    slug: string;
    token: string | null;
    bookingId: string;
    now?: Date;
  }): Promise<{ shop: Shop; booking: RentalBooking }> {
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
    if (booking.status !== "pending" || booking.depositStatus !== "unpaid") {
      throw new RentalServiceError("invalid_transition");
    }
    const now = input.now ?? new Date();
    if (booking.paymentDueAt && Date.parse(booking.paymentDueAt) <= now.getTime()) {
      throw new RentalServiceError("invalid_transition");
    }
    return { shop, booking };
  }
}
