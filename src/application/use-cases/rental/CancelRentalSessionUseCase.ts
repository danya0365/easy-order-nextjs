import type { RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface CancelRentalSessionInput {
  shopId: string;
  sessionId: string;
  performedBy?: string | null;
  now?: Date;
}

/** Cancel a session before it is settled — no charge. */
export class CancelRentalSessionUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: CancelRentalSessionInput): Promise<RentalSession> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const session = await this.rental.findSessionById(
      input.shopId,
      input.sessionId,
    );
    if (!session) throw new RentalServiceError("not_found");
    if (session.orderId) throw new RentalServiceError("already_settled");
    if (session.status === "cancelled") return session;

    const now = input.now ?? new Date();
    const cancelled = await this.rental.cancelSession(input.shopId, session.id, {
      endedAt: now.toISOString(),
      performedBy: input.performedBy ?? null,
    });
    const plannedEnd = session.plannedEndAt
      ? Date.parse(session.plannedEndAt)
      : 0;
    if (plannedEnd > now.getTime()) {
      await new NotifyWaitlistOnSlotFreeUseCase(
        this.rental,
        this.notifications,
      ).execute({
        shopId: session.shopId,
        resourceId: session.resourceId,
        startsAt: session.startedAt,
        endsAt: session.plannedEndAt!,
        now,
      });
    }
    return cancelled;
  }
}
