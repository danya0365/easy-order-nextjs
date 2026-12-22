import type { RentalWaitlistEntry } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { canUseWaitlistEntry } from "@/src/domain/services/rental-booking";
import { RentalServiceError } from "./rental-errors";

/** Shop marks a waitlist entry as notified (customer contacted out-of-band). */
export class NotifyRentalWaitlistUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    shopId: string;
    waitlistId: string;
    now?: Date;
  }): Promise<RentalWaitlistEntry> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const entry = await this.rental.findWaitlistEntryById(
      input.shopId,
      input.waitlistId,
    );
    if (!entry) throw new RentalServiceError("not_found");
    if (entry.status === "notified") return entry;
    const now = input.now ?? new Date();
    if (!canUseWaitlistEntry(entry, now)) {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.updateWaitlistStatus(
        input.shopId,
        entry.id,
        "notified",
        {
          notifiedAt: now.toISOString(),
          allowedFrom: ["waiting"],
        },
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
