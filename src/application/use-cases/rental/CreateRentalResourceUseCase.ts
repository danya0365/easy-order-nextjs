import type {
  RentalResource,
  RentalResourceKind,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { normalizeRentalResourceRule } from "@/src/domain/services/rental-billing";
import { RentalServiceError } from "./rental-errors";

export interface CreateRentalResourceInput {
  shopId: string;
  name: string;
  kind?: RentalResourceKind;
  hourlyRateSatang: number;
  overtimeRateSatang?: number | null;
  billingUnitMinutes?: number;
  minimumMinutes?: number;
  graceMinutes?: number;
  sortOrder?: number;
}

function cleanName(name: string): string {
  const value = name.trim();
  if (value.length < 1 || value.length > 60) {
    throw new RentalServiceError(
      "invalid_input",
      "ชื่อเครื่องต้องยาว 1–60 ตัวอักษร",
    );
  }
  return value;
}

function normalizeKind(kind: RentalResourceKind | undefined): RentalResourceKind {
  return kind === "other" ? "other" : "ps5";
}

/** Create a rentable resource (PS5 console / other hourly equipment). */
export class CreateRentalResourceUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: CreateRentalResourceInput): Promise<RentalResource> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    let rule;
    try {
      rule = normalizeRentalResourceRule({
        hourlyRateSatang: input.hourlyRateSatang,
        overtimeRateSatang: input.overtimeRateSatang ?? null,
        billingUnitMinutes: input.billingUnitMinutes,
        minimumMinutes: input.minimumMinutes,
        graceMinutes: input.graceMinutes,
      });
    } catch (e) {
      throw new RentalServiceError(
        "invalid_input",
        e instanceof Error ? e.message : undefined,
      );
    }

    return this.rental.createResource({
      shopId: shop.id,
      name: cleanName(input.name),
      kind: normalizeKind(input.kind),
      ...rule,
      sortOrder: Math.trunc(input.sortOrder ?? 0),
    });
  }
}
