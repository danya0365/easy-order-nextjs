import type { RentalWaitlistEntry } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { canCustomerCancelWaitlist } from "@/src/domain/services/rental-booking";
import { RentalServiceError } from "./rental-errors";

/** Customer self-service cancel for a waitlist entry, identified by member cookie. */
export class CancelCustomerRentalWaitlistUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: {
    slug: string;
    token: string | null;
    waitlistId: string;
    now?: Date;
  }): Promise<RentalWaitlistEntry> {
    const shop = await this.shops.findBySlug(input.slug);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");
    if (!input.token) throw new RentalServiceError("forbidden");

    const found = await this.devices.findByToken(input.token);
    if (!found || found.customer.shopId !== shop.id) {
      throw new RentalServiceError("forbidden");
    }
    const entry = await this.rental.findWaitlistEntryById(
      shop.id,
      input.waitlistId,
    );
    if (!entry || entry.customerId !== found.customer.id) {
      throw new RentalServiceError("not_found");
    }
    if (!canCustomerCancelWaitlist(entry, input.now ?? new Date())) {
      throw new RentalServiceError("invalid_transition");
    }
    try {
      return await this.rental.updateWaitlistStatus(
        shop.id,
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
