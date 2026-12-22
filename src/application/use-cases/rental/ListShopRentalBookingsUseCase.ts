import type {
  RentalBookingView,
  RentalResource,
  RentalWaitlistView,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface ShopRentalWaitlistEntry extends RentalWaitlistView {
  /** True when the requested slot is in the future and currently conflict-free. */
  slotFree: boolean;
}

export interface ShopRentalBookings {
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
  waitlist: ShopRentalWaitlistEntry[];
  resources: RentalResource[];
  /** No-shows per customer phone in the last 90 days (for staff awareness). */
  noShowCounts: Record<string, number>;
}

/** Shop-side bookings page: active resources + upcoming/recent bookings. */
export class ListShopRentalBookingsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(
    shopId: string,
    opts: { now?: Date } = {},
  ): Promise<ShopRentalBookings> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const now = opts.now ?? new Date();
    const nowMs = now.getTime();
    const noShowSince = new Date(
      nowMs - 90 * 24 * 60 * 60_000,
    ).toISOString();
    const [resources, bookings, waitlist, noShowCounts] = await Promise.all([
      this.rental.listActiveResources(shop.id),
      this.rental.listBookingsByShop(shop.id, { limit: 300 }),
      this.rental.listWaitlistByShop(shop.id, {
        statuses: ["waiting", "notified"],
        limit: 100,
      }),
      this.rental.listNoShowCountsByPhone(shop.id, noShowSince),
    ]);

    const upcoming: RentalBookingView[] = [];
    const history: RentalBookingView[] = [];
    for (const b of bookings) {
      const endsMs = Date.parse(b.endsAt);
      const isUpcoming =
        ((b.status === "pending" || b.status === "booked") &&
          endsMs >= nowMs - 30 * 60_000) ||
        (b.status === "seated" && endsMs >= nowMs - 2 * 60 * 60_000);
      if (isUpcoming) upcoming.push(b);
      else history.push(b);
    }
    upcoming.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    history.sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

    const activeWaitlist = waitlist.filter(
      (w) => Date.parse(w.endsAt) > nowMs,
    );
    const waitlistWithAvailability: ShopRentalWaitlistEntry[] =
      await Promise.all(
        activeWaitlist.map(async (w) => {
          const conflict =
            Date.parse(w.startsAt) > nowMs
              ? await this.rental.findSlotConflict({
                  shopId: shop.id,
                  resourceId: w.resourceId,
                  startsAt: w.startsAt,
                  endsAt: w.endsAt,
                  now,
                })
              : "booking";
          return { ...w, slotFree: conflict === null };
        }),
      );

    return {
      upcoming,
      history,
      waitlist: waitlistWithAvailability,
      resources,
      noShowCounts,
    };
  }
}
