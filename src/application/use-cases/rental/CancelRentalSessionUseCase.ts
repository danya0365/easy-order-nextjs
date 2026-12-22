import type { RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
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
    return this.rental.cancelSession(input.shopId, session.id, {
      endedAt: now.toISOString(),
      performedBy: input.performedBy ?? null,
    });
  }
}
