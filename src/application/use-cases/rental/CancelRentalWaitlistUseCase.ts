import type { RentalWaitlistEntry } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RentalServiceError } from "./rental-errors";

/** Shop cancels a waitlist entry. */
export class CancelRentalWaitlistUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    shopId: string;
    waitlistId: string;
  }): Promise<RentalWaitlistEntry> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const entry = await this.rental.findWaitlistEntryById(
      input.shopId,
      input.waitlistId,
    );
    if (!entry) throw new RentalServiceError("not_found");
    if (entry.status === "cancelled") return entry;
    if (entry.status !== "waiting" && entry.status !== "notified") {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.updateWaitlistStatus(
        input.shopId,
        entry.id,
        "cancelled",
        { allowedFrom: ["waiting", "notified"] },
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ไม่พบคิวรอ")) {
        throw new RentalServiceError("not_found", message);
      }
      if (message.includes("ถูกดำเนินการ")) {
        throw new RentalServiceError("invalid_transition", message);
      }
      throw e;
    }
  }
}
