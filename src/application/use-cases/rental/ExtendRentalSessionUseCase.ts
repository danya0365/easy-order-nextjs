import type { RentalSession } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { RENTAL_MAX_PLANNED_MINUTES } from "@/src/domain/services/rental-billing";
import { RentalServiceError } from "./rental-errors";

export interface ExtendRentalSessionInput {
  shopId: string;
  sessionId: string;
  plannedEndAt: string;
  now?: Date;
}

/** Push a session's planned end later (extends the regular-rate window). */
export class ExtendRentalSessionUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: ExtendRentalSessionInput): Promise<RentalSession> {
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
    const plannedMs = Date.parse(input.plannedEndAt);
    if (!Number.isFinite(plannedMs)) {
      throw new RentalServiceError("invalid_input", "เวลาสิ้นสุดไม่ถูกต้อง");
    }
    const currentEndMs = session.plannedEndAt
      ? Date.parse(session.plannedEndAt)
      : now.getTime();
    const baseline = Math.max(currentEndMs, now.getTime());
    if (plannedMs <= baseline) {
      throw new RentalServiceError(
        "invalid_input",
        "เวลาสิ้นสุดใหม่ต้องช้ากว่าเวลาที่วางแผนไว้เดิม",
      );
    }
    const startedMs = Date.parse(session.startedAt);
    if (plannedMs - startedMs > RENTAL_MAX_PLANNED_MINUTES * 60_000) {
      throw new RentalServiceError(
        "invalid_input",
        "เวลาที่วางแผนยาวเกิน 24 ชั่วโมง",
      );
    }

    return this.rental.updatePlannedEnd(
      input.shopId,
      session.id,
      new Date(plannedMs).toISOString(),
    );
  }
}
