import type {
  RentalBookingView,
  RentalResource,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface ShopRentalBookings {
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
  resources: RentalResource[];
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
    const [resources, bookings] = await Promise.all([
      this.rental.listActiveResources(shop.id),
      this.rental.listBookingsByShop(shop.id, { limit: 300 }),
    ]);

    const upcoming: RentalBookingView[] = [];
    const history: RentalBookingView[] = [];
    for (const b of bookings) {
      const endsMs = Date.parse(b.endsAt);
      const isUpcoming =
        (b.status === "booked" && endsMs >= nowMs - 30 * 60_000) ||
        (b.status === "seated" && endsMs >= nowMs - 2 * 60 * 60_000);
      if (isUpcoming) upcoming.push(b);
      else history.push(b);
    }
    upcoming.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    history.sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

    return { upcoming, history, resources };
  }
}
