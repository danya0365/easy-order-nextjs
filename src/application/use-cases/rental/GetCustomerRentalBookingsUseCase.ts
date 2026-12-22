import type {
  Customer,
  RentalBookingView,
  Shop,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";

export interface CustomerRentalBookings {
  shop: Shop;
  customer: Customer;
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
}

/**
 * Resolve a member device token (eo_member_<slug> cookie) into that customer's
 * own rental bookings at the shop. Returns null when the token doesn't resolve
 * to a customer of THIS shop (never leaks other customers' bookings).
 */
export class GetCustomerRentalBookingsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(
    slug: string,
    token: string | null,
    now: Date = new Date(),
  ): Promise<CustomerRentalBookings | null> {
    if (!token) return null;
    const shop = await this.shops.findBySlug(slug);
    if (!shop) return null;
    const found = await this.devices.findByToken(token);
    if (!found || found.customer.shopId !== shop.id) return null;

    const all = await this.rental.listBookingsByCustomer(
      shop.id,
      found.customer.id,
    );
    const nowMs = now.getTime();
    const upcoming = all
      .filter(
        (b) =>
          (b.status === "booked" || b.status === "seated") &&
          Date.parse(b.endsAt) >= nowMs,
      )
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const upcomingIds = new Set(upcoming.map((b) => b.id));
    const history = all
      .filter((b) => !upcomingIds.has(b.id))
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

    return { shop, customer: found.customer, upcoming, history };
  }
}
