import type { PosShift } from "@/src/domain/entities";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import { ShiftServiceError } from "./shift-errors";

export interface OpenShiftInput {
  shopId: string;
  openingFloatSatang: number;
  openedBy?: string | null;
  note?: string | null;
  now?: Date;
}

/** Open a new cashier shift; a shop can only have one open shift at a time. */
export class OpenShiftUseCase {
  constructor(private readonly shifts: IPosShiftRepository) {}

  async execute(input: OpenShiftInput): Promise<PosShift> {
    if (
      !Number.isInteger(input.openingFloatSatang) ||
      input.openingFloatSatang < 0
    ) {
      throw new ShiftServiceError("invalid_input");
    }
    const existing = await this.shifts.findOpenByShop(input.shopId);
    if (existing) throw new ShiftServiceError("shift_already_open");
    const now = input.now ?? new Date();
    return this.shifts.create({
      shopId: input.shopId,
      openedBy: input.openedBy ?? null,
      openedAt: now.toISOString(),
      openingFloatSatang: input.openingFloatSatang,
      note: input.note?.trim() || null,
    });
  }
}
