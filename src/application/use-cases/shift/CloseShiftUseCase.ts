import type { PosShift } from "@/src/domain/entities";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import { ShiftServiceError } from "./shift-errors";

export interface CloseShiftInput {
  shopId: string;
  /** Defaults to the currently open shift. */
  shiftId?: string | null;
  countedCashSatang: number;
  closedBy?: string | null;
  note?: string | null;
  now?: Date;
}

export interface CloseShiftResult {
  shift: PosShift;
  cashInSatang: number;
  cashRefundSatang: number;
  expectedCashSatang: number;
  countedCashSatang: number;
  varianceSatang: number;
}

/**
 * Close the current shift: expected = opening float + cash payments − cash
 * refunds in this shift; variance = counted − expected. Refuses to close while
 * unpaid bills of the shift or open/unsettled rental sessions remain.
 */
export class CloseShiftUseCase {
  constructor(
    private readonly shifts: IPosShiftRepository,
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly rental: IRentalRepository,
  ) {}

  async execute(input: CloseShiftInput): Promise<CloseShiftResult> {
    if (
      !Number.isInteger(input.countedCashSatang) ||
      input.countedCashSatang < 0
    ) {
      throw new ShiftServiceError("invalid_input");
    }
    const shift = input.shiftId
      ? await this.shifts.findById(input.shopId, input.shiftId)
      : await this.shifts.findOpenByShop(input.shopId);
    if (!shift) throw new ShiftServiceError("no_open_shift");
    if (shift.status !== "open") {
      throw new ShiftServiceError("shift_not_found");
    }

    const unpaid = await this.orders.countUnpaidByShift(
      input.shopId,
      shift.id,
    );
    if (unpaid > 0) throw new ShiftServiceError("open_bills");
    const [active, unsettled] = await Promise.all([
      this.rental.listActiveSessions(input.shopId),
      this.rental.listUnsettledSessions(input.shopId),
    ]);
    if (active.length > 0 || unsettled.length > 0) {
      throw new ShiftServiceError("active_rentals");
    }

    const [cashInSatang, cashRefundSatang] = await Promise.all([
      this.payments.sumCashByShift(input.shopId, shift.id),
      this.payments.sumCashRefundsByShift(input.shopId, shift.id),
    ]);
    const expectedCashSatang =
      shift.openingFloatSatang + cashInSatang - cashRefundSatang;
    const varianceSatang = input.countedCashSatang - expectedCashSatang;
    const now = input.now ?? new Date();
    const closed = await this.shifts.close(input.shopId, shift.id, {
      closedBy: input.closedBy ?? null,
      closedAt: now.toISOString(),
      expectedCashSatang,
      countedCashSatang: input.countedCashSatang,
      varianceSatang,
      note: input.note?.trim() || shift.note,
    });
    if (!closed) throw new ShiftServiceError("no_open_shift");
    return {
      shift: closed,
      cashInSatang,
      cashRefundSatang,
      expectedCashSatang,
      countedCashSatang: input.countedCashSatang,
      varianceSatang,
    };
  }
}
