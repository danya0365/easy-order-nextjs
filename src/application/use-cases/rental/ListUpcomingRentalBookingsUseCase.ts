import type { RentalBookingView } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RENTAL_BOOKING_REMINDER_WINDOW_MINUTES } from "@/src/domain/services/rental-booking";

/**
 * Bookings that should get a reminder now: status `booked`, starting within the
 * next 24h, at shops whose rental module is still effective. Deduping the
 * actual send is the caller's job (cron uses the rate-limit store).
 */
export class ListUpcomingRentalBookingsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(now: Date = new Date()): Promise<RentalBookingView[]> {
    const fromISO = now.toISOString();
    const toISO = new Date(
      now.getTime() + RENTAL_BOOKING_REMINDER_WINDOW_MINUTES * 60_000,
    ).toISOString();
    const rows = await this.rental.listBookingsForReminder(fromISO, toISO);
    if (rows.length === 0) return [];

    const effectiveByShop = new Map<string, boolean>();
    const out: RentalBookingView[] = [];
    for (const row of rows) {
      let ok = effectiveByShop.get(row.shopId);
      if (ok === undefined) {
        const shop = await this.shops.findById(row.shopId);
        ok = !!shop && isRentalEffective(shop);
        effectiveByShop.set(row.shopId, ok);
      }
      if (ok) out.push(row);
    }
    return out;
  }
}
