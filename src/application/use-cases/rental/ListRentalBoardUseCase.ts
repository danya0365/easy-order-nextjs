import type {
  RentalResource,
  RentalSessionView,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

export interface RentalBoard {
  resources: RentalResource[];
  activeSessions: RentalSessionView[];
  unsettledSessions: RentalSessionView[];
  recentSessions: RentalSessionView[];
}

/** Board data: active resources + running timers + stopped/unsettled + recent. */
export class ListRentalBoardUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(shopId: string): Promise<RentalBoard> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const [resources, activeSessions, unsettledSessions, recentSessions] =
      await Promise.all([
        this.rental.listResourcesByShop(shop.id),
        this.rental.listActiveSessions(shop.id),
        this.rental.listUnsettledSessions(shop.id),
        this.rental.listSessionsByShop(shop.id, { limit: 30 }),
      ]);
    return { resources, activeSessions, unsettledSessions, recentSessions };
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
