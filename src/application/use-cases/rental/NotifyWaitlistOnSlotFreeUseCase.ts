import type { RentalWaitlistEntry } from "@/src/domain/entities";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { canUseWaitlistEntry } from "@/src/domain/services/rental-booking";

/**
 * When a rental slot is freed (booking cancelled/rejected/expired/rescheduled
 * or a session stopped/cancelled), automatically move overlapping `waiting`
 * waitlist entries to `notified` and tell the shop owner to contact them.
 * Best-effort: failures never roll back the action that freed the slot.
 */
export class NotifyWaitlistOnSlotFreeUseCase {
  constructor(
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: {
    shopId: string;
    resourceId: string;
    startsAt: string;
    endsAt: string;
    now?: Date;
  }): Promise<RentalWaitlistEntry[]> {
    const now = input.now ?? new Date();
    try {
      const matches = await this.rental.listWaitlistForSlot(
        input.shopId,
        input.resourceId,
        input.startsAt,
        input.endsAt,
      );
      const notified: RentalWaitlistEntry[] = [];
      for (const entry of matches) {
        if (!canUseWaitlistEntry(entry, now)) continue;
        try {
          notified.push(
            await this.rental.updateWaitlistStatus(
              input.shopId,
              entry.id,
              "notified",
              {
                notifiedAt: now.toISOString(),
                allowedFrom: ["waiting"],
              },
            ),
          );
        } catch {
          /* raced with a manual notify/cancel/convert — skip */
        }
      }
      if (notified.length > 0 && this.notifications) {
        const resource = await this.rental.findResourceById(
          input.shopId,
          input.resourceId,
        );
        const names = notified
          .map((n) => `${n.customerName} (${n.customerPhone})`)
          .slice(0, 3)
          .join(", ");
        await this.notifications.notifyShopOwner(input.shopId, {
          type: "rental_waitlist_notified",
          title: `ช่วงเวลาว่างแล้ว: ${resource?.name ?? "เครื่องให้เช่า"}`,
          body: `มีคิวรอ ${notified.length} รายที่รอช่วงเวลานี้ — ${names}${notified.length > 3 ? " …" : ""}`,
          linkUrl: "/shop/rental/bookings",
        });
      }
      return notified;
    } catch {
      return [];
    }
  }
}
