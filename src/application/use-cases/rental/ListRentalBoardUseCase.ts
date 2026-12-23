import type {
  RentalBookingView,
  RentalResource,
  RentalSessionView,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { creditDayOf, creditDayWindow } from "@/src/domain/services/credit";
import { RentalServiceError } from "./rental-errors";

export interface RentalBoard {
  resources: RentalResource[];
  activeSessions: RentalSessionView[];
  unsettledSessions: RentalSessionView[];
  recentSessions: RentalSessionView[];
  /** Today's (Asia/Bangkok) bookings that are still relevant for the counter. */
  todayBookings: RentalBookingView[];
}

/** Board data: active resources + running timers + stopped/unsettled + recent. */
export class ListRentalBoardUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(shopId: string, opts: { now?: Date } = {}): Promise<RentalBoard> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const now = opts.now ?? new Date();
    const today = creditDayOf(now, "00:00");
    const day = creditDayWindow(today, "00:00");

    const [
      resources,
      activeSessions,
      unsettledSessions,
      recentSessions,
      dayBookings,
    ] = await Promise.all([
      this.rental.listResourcesByShop(shop.id),
      this.rental.listActiveSessions(shop.id),
      this.rental.listUnsettledSessions(shop.id),
      this.rental.listSessionsByShop(shop.id, { limit: 30 }),
      this.rental.listBookingsByShop(shop.id, {
        statuses: ["pending", "booked", "seated"],
        fromISO: day.start.toISOString(),
        toISO: day.end.toISOString(),
        limit: 200,
      }),
    ]);

    // Keep bookings the attendant can still act on: anything ending in the
    // last 30 min or later, and `seated` only while its session is still live.
    const activeSessionIds = new Set(activeSessions.map((s) => s.id));
    const cutoffMs = now.getTime() - 30 * 60_000;
    const todayBookings = dayBookings
      .filter((b) => {
        if (Date.parse(b.endsAt) < cutoffMs) return false;
        if (b.status === "seated") {
          return !!b.sessionId && activeSessionIds.has(b.sessionId);
        }
        return true;
      })
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));

    return {
      resources,
      activeSessions,
      unsettledSessions,
      recentSessions,
      todayBookings,
    };
  }
}

/** All resources (including inactive) for the resource settings page. */
export class ListRentalResourcesUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(shopId: string): Promise<RentalResource[]> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");
    return this.rental.listResourcesByShop(shop.id);
  }
}
