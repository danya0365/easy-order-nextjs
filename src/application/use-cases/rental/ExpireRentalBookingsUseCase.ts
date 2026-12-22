import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { resolveDepositOnTerminalStatus } from "@/src/domain/services/rental-booking";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";

/**
 * Cron: release pending booking holds whose deposit deadline passed or whose
 * slot already started. Only shops with an effective rental module are touched.
 */
export class ExpireRentalBookingsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(now: Date = new Date()): Promise<{ expired: number }> {
    const due = await this.rental.listBookingsForExpiry(now.toISOString());
    if (due.length === 0) return { expired: 0 };

    const effectiveByShop = new Map<string, boolean>();
    let expired = 0;
    for (const booking of due) {
      let ok = effectiveByShop.get(booking.shopId);
      if (ok === undefined) {
        const shop = await this.shops.findById(booking.shopId);
        ok = !!shop && isRentalEffective(shop);
        effectiveByShop.set(booking.shopId, ok);
      }
      if (!ok) continue;
      try {
        const depositResolution = resolveDepositOnTerminalStatus({
          booking,
          status: "expired",
          actor: "system",
          now,
        });
        await this.rental.updateBookingStatus(
          booking.shopId,
          booking.id,
          "expired",
          {
            updatedBy: null,
            allowedFrom: ["pending"],
            depositResolution,
            depositResolvedAt: depositResolution ? now.toISOString() : null,
          },
        );
        expired++;
        await new NotifyWaitlistOnSlotFreeUseCase(
          this.rental,
          this.notifications,
        ).execute({
          shopId: booking.shopId,
          resourceId: booking.resourceId,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          now,
        });
      } catch {
        /* raced with confirmation/cancellation — next run is safe */
      }
    }
    return { expired };
  }
}
