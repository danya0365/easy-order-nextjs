import type { RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { NotificationService } from "@/src/application/services/NotificationService";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { quoteRentalCharge } from "@/src/domain/services/rental-billing";
import { NotifyWaitlistOnSlotFreeUseCase } from "./NotifyWaitlistOnSlotFreeUseCase";
import { RentalServiceError } from "./rental-errors";

export interface StopRentalSessionInput {
  shopId: string;
  sessionId: string;
  performedBy?: string | null;
  /** Server clock (tests may pin it). Never trust a client-supplied time. */
  now?: Date;
}

/**
 * Stop a running session. The end time is the server clock and the charge is
 * computed from the billing snapshot stored at start, then persisted on the
 * session (ended, awaiting settlement).
 */
export class StopRentalSessionUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly notifications?: NotificationService,
  ) {}

  async execute(input: StopRentalSessionInput): Promise<RentalSession> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const session = await this.rental.findSessionById(
      input.shopId,
      input.sessionId,
    );
    if (!session) throw new RentalServiceError("not_found");
    if (session.status !== "active") throw new RentalServiceError("not_active");

    const now = input.now ?? new Date();
    const endedAt = now.toISOString();

    let quote;
    try {
      quote = quoteRentalCharge({
        startedAt: session.startedAt,
        endedAt,
        plannedEndAt: session.plannedEndAt,
        hourlyRateSatang: session.rateSnapshotSatang,
        overtimeRateSatang: session.overtimeRateSnapshotSatang,
        billingUnitMinutes: session.billingUnitMinutesSnapshot,
        minimumMinutes: session.minimumMinutesSnapshot,
        graceMinutes: session.graceMinutesSnapshot,
      });
    } catch (e) {
      throw new RentalServiceError(
        "invalid_input",
        e instanceof Error ? e.message : undefined,
      );
    }

    const finished = await this.rental.finishSession(input.shopId, session.id, {
      endedAt,
      durationMinutes: quote.durationMinutes,
      chargeSatang: quote.totalSatang,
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
    return finished;
  }
}
