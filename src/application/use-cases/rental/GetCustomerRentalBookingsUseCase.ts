import type {
  Customer,
  RentalBookingView,
  RentalWaitlistView,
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
  waitlist: RentalWaitlistView[];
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

    const [all, waitlist] = await Promise.all([
      this.rental.listBookingsByCustomer(shop.id, found.customer.id),
      this.rental.listWaitlistByCustomer(shop.id, found.customer.id, {
        statuses: ["waiting", "notified"],
        limit: 50,
      }),
    ]);
    const nowMs = now.getTime();
    const upcoming = all
      .filter(
        (b) =>
          (b.status === "pending" ||
            b.status === "booked" ||
            b.status === "seated") &&
          Date.parse(b.endsAt) >= nowMs,
      )
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const upcomingIds = new Set(upcoming.map((b) => b.id));
    const history = all
      .filter((b) => !upcomingIds.has(b.id))
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

    const activeWaitlist = waitlist.filter(
      (w) => Date.parse(w.endsAt) >= nowMs,
    );

    return {
      shop,
      customer: found.customer,
      upcoming,
      history,
      waitlist: activeWaitlist,
    };
  }
}
