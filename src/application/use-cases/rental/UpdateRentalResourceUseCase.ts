import type {
  RentalResource,
  RentalResourceKind,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { normalizeRentalResourceRule } from "@/src/domain/services/rental-billing";
import { RentalServiceError } from "./rental-errors";

export interface UpdateRentalResourceInput {
  name?: string;
  kind?: RentalResourceKind;
  hourlyRateSatang?: number;
  overtimeRateSatang?: number | null;
  billingUnitMinutes?: number;
  minimumMinutes?: number;
  graceMinutes?: number;
  isActive?: boolean;
  sortOrder?: number;
}

/**
 * Edit a resource's name/rate rule. Rate changes only affect sessions started
 * after the edit — in-flight and historical sessions keep their snapshot.
 */
export class UpdateRentalResourceUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(
    shopId: string,
    resourceId: string,
    input: UpdateRentalResourceInput,
  ): Promise<RentalResource> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const existing = await this.rental.findResourceById(shopId, resourceId);
    if (!existing) throw new RentalServiceError("not_found");

    const patch: UpdateRentalResourceInput = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (name.length < 1 || name.length > 60) {
        throw new RentalServiceError(
          "invalid_input",
          "ชื่อเครื่องต้องยาว 1–60 ตัวอักษร",
        );
      }
      patch.name = name;
    }
    if (input.kind !== undefined) {
      patch.kind = input.kind === "other" ? "other" : "ps5";
    }

    // Validate the whole rule as a unit so a partial edit can't create an
    // inconsistent rate/unit/minimum combination.
    const ruleChanged =
      input.hourlyRateSatang !== undefined ||
      input.overtimeRateSatang !== undefined ||
      input.billingUnitMinutes !== undefined ||
      input.minimumMinutes !== undefined ||
      input.graceMinutes !== undefined;
    if (ruleChanged) {
      let rule;
      try {
        rule = normalizeRentalResourceRule({
          hourlyRateSatang: input.hourlyRateSatang ?? existing.hourlyRateSatang,
          overtimeRateSatang:
            input.overtimeRateSatang !== undefined
              ? input.overtimeRateSatang
              : existing.overtimeRateSatang,
          billingUnitMinutes:
            input.billingUnitMinutes ?? existing.billingUnitMinutes,
          minimumMinutes: input.minimumMinutes ?? existing.minimumMinutes,
          graceMinutes: input.graceMinutes ?? existing.graceMinutes,
        });
      } catch (e) {
        throw new RentalServiceError(
          "invalid_input",
          e instanceof Error ? e.message : undefined,
        );
      }
      Object.assign(patch, rule);
    }

    if (input.isActive !== undefined) patch.isActive = input.isActive;
    if (input.sortOrder !== undefined) {
      patch.sortOrder = Math.trunc(input.sortOrder);
    }

    return this.rental.updateResource(shopId, resourceId, patch);
  }
}
