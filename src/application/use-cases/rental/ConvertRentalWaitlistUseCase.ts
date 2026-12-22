import type { RentalBooking, RentalWaitlistEntry } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { canUseWaitlistEntry } from "@/src/domain/services/rental-booking";
import { CreateRentalBookingUseCase } from "./CreateRentalBookingUseCase";
import { RentalServiceError } from "./rental-errors";

export interface ConvertRentalWaitlistInput {
  shopId: string;
  waitlistId: string;
  performedBy?: string | null;
  now?: Date;
}

/** Shop converts a waitlist entry into a confirmed booking once the slot is free. */
export class ConvertRentalWaitlistUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly customers?: ICustomerRepository,
  ) {}

  async execute(
    input: ConvertRentalWaitlistInput,
  ): Promise<{ booking: RentalBooking; waitlist: RentalWaitlistEntry }> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const entry = await this.rental.findWaitlistEntryById(
      input.shopId,
      input.waitlistId,
    );
    if (!entry) throw new RentalServiceError("not_found");
    const now = input.now ?? new Date();
    if (!canUseWaitlistEntry(entry, now)) {
      throw new RentalServiceError("invalid_transition");
    }

    const booking = await new CreateRentalBookingUseCase(
      this.shops,
      this.rental,
      this.customers,
    ).execute({
      shopId: input.shopId,
      resourceId: entry.resourceId,
      customerId: entry.customerId,
      customerName: entry.customerName,
      customerPhone: entry.customerPhone,
      startsAt: entry.startsAt,
      durationMinutes: entry.durationMinutes,
      note: entry.note,
      createdBy: input.performedBy ?? null,
      linkCustomer: !entry.customerId,
      now,
    });

    try {
      const waitlist = await this.rental.updateWaitlistStatus(
        input.shopId,
        entry.id,
        "converted",
        {
          convertedBookingId: booking.id,
          allowedFrom: ["waiting", "notified"],
        },
      );
      return { booking, waitlist };
    } catch (e) {
      // Roll back the booking if someone else already converted/cancelled the entry.
      await this.rental
        .updateBookingStatus(input.shopId, booking.id, "cancelled", {
          updatedBy: input.performedBy ?? null,
          allowedFrom: ["pending", "booked"],
        })
        .catch(() => {});
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ไม่พบคิวรอ")) {
        throw new RentalServiceError("not_found", message);
      }
      throw new RentalServiceError("invalid_transition", message);
    }
  }
}
