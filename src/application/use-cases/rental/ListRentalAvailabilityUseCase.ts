import type {
  RentalBusyInterval,
  RentalResourceAvailability,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { creditDayOf, creditDayWindow } from "@/src/domain/services/credit";
import { effectiveSessionEnd } from "@/src/domain/services/rental-booking";
import { RentalServiceError } from "./rental-errors";

export interface RentalAvailability {
  /** Bangkok calendar day, "YYYY-MM-DD". */
  date: string;
  dayStartISO: string;
  dayEndISO: string;
  resources: RentalResourceAvailability[];
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Public availability for one Bangkok day: active resources with their busy
 * intervals (bookings + running sessions). Never exposes customer PII.
 */
export class ListRentalAvailabilityUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    shopId: string;
    date?: string | null;
    now?: Date;
  }): Promise<RentalAvailability> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const now = input.now ?? new Date();
    const today = creditDayOf(now, "00:00");
    const date = input.date && YMD_RE.test(input.date) ? input.date : today;
    const { start, end } = creditDayWindow(date, "00:00");
    const dayStartISO = start.toISOString();
    const dayEndISO = end.toISOString();

    const [resources, bookings, activeSessions] = await Promise.all([
      this.rental.listActiveResources(shop.id),
      this.rental.listBookingsByShop(shop.id, {
        fromISO: dayStartISO,
        toISO: dayEndISO,
        statuses: ["pending", "booked"],
        limit: 500,
      }),
      this.rental.listActiveSessions(shop.id),
    ]);

    const busyByResource = new Map<string, RentalBusyInterval[]>();
    const addBusy = (resourceId: string, interval: RentalBusyInterval) => {
      const list = busyByResource.get(resourceId) ?? [];
      list.push(interval);
      busyByResource.set(resourceId, list);
    };

    for (const b of bookings) {
      addBusy(b.resourceId, {
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        kind: "booking",
      });
    }
    for (const s of activeSessions) {
      const sessionStart = Date.parse(s.startedAt);
      const sessionEnd = effectiveSessionEnd(s, now);
      const startISO = new Date(sessionStart).toISOString();
      const endISO = new Date(sessionEnd).toISOString();
      if (sessionStart < end.getTime() && start.getTime() < sessionEnd) {
        addBusy(s.resourceId, {
          startsAt: startISO,
          endsAt: endISO,
          kind: "session",
        });
      }
    }

    return {
      date,
      dayStartISO,
      dayEndISO,
      resources: resources.map((resource) => ({
        resource,
        busy: (busyByResource.get(resource.id) ?? []).sort(
          (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
        ),
      })),
    };
  }
}
