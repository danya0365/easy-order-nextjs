import type { PosShift } from "@/src/domain/entities";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";

export interface CurrentShiftSummary {
  shift: PosShift;
  cashInSatang: number;
  cashRefundSatang: number;
  expectedCashSatang: number;
}

export interface ShiftOverview {
  current: CurrentShiftSummary | null;
  history: PosShift[];
}

/** Current open shift (with live expected cash) + recent shift history. */
export class GetShiftOverviewUseCase {
  constructor(
    private readonly shifts: IPosShiftRepository,
    private readonly payments: IOrderPaymentRepository,
  ) {}

  async execute(shopId: string, limit = 30): Promise<ShiftOverview> {
    const [open, all] = await Promise.all([
      this.shifts.findOpenByShop(shopId),
      this.shifts.listByShop(shopId, limit),
    ]);
    let current: CurrentShiftSummary | null = null;
    if (open) {
      const [cashInSatang, cashRefundSatang] = await Promise.all([
        this.payments.sumCashByShift(shopId, open.id),
        this.payments.sumCashRefundsByShift(shopId, open.id),
      ]);
      current = {
        shift: open,
        cashInSatang,
        cashRefundSatang,
        expectedCashSatang:
          open.openingFloatSatang + cashInSatang - cashRefundSatang,
      };
    }
    return { current, history: all };
  }
}
