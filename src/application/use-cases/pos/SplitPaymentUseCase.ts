import type {
  OrderPayment,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import {
  RecordOrderPaymentUseCase,
  type DirectTenderMethod,
} from "./RecordOrderPaymentUseCase";
import { PosServiceError } from "./pos-errors";

export interface SplitTenderInput {
  method: DirectTenderMethod;
  amountSatang: number;
  reference?: string | null;
}

export interface SplitPaymentInput {
  shopId: string;
  orderId: string;
  payments: SplitTenderInput[];
  performedBy?: string | null;
  /** Prefix for per-tender idempotency keys. */
  idempotencyKeyPrefix?: string | null;
  now?: Date;
}

export interface SplitPaymentResult {
  order: OrderWithItems;
  payments: OrderPayment[];
  fullyPaid: boolean;
}

/**
 * Pay an existing bill with several tenders (e.g. cash 100 + QR 50). The sum
 * may not exceed the remaining balance; the bill becomes paid when the final
 * tender completes it.
 */
export class SplitPaymentUseCase {
  private readonly record: RecordOrderPaymentUseCase;

  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    shifts: IPosShiftRepository,
    earnPoints?: EarnPointsFromOrderUseCase,
  ) {
    this.record = new RecordOrderPaymentUseCase(
      orders,
      payments,
      shifts,
      earnPoints,
    );
  }

  async execute(input: SplitPaymentInput): Promise<SplitPaymentResult> {
    const rows = input.payments ?? [];
    if (rows.length === 0) throw new PosServiceError("invalid_input");
    for (const r of rows) {
      if (!Number.isInteger(r.amountSatang) || r.amountSatang <= 0) {
        throw new PosServiceError("invalid_input");
      }
      if (r.method !== "cash" && r.method !== "promptpay_qr" && r.method !== "transfer") {
        throw new PosServiceError("invalid_input");
      }
    }
    const order = await this.orders.findById(input.shopId, input.orderId);
    if (!order) throw new PosServiceError("order_not_found");
    if (order.paymentMethod === "tab") {
      throw new PosServiceError("order_not_payable");
    }
    const prefix = input.idempotencyKeyPrefix?.trim() || null;
    // Idempotent retry: the first tender of this split was already recorded.
    if (prefix) {
      const prior = await this.payments.findPaymentByIdempotencyKey(
        input.shopId,
        `${prefix}:0`,
      );
      if (prior) {
        if (prior.orderId !== order.id) {
          throw new PosServiceError("invalid_input");
        }
        const existing =
          (await this.payments.listActivePaymentsByOrder(
            input.shopId,
            order.id,
          )) ?? [];
        return {
          order,
          payments: existing,
          fullyPaid: order.paymentStatus === "paid",
        };
      }
    }
    if (order.paymentStatus === "paid") {
      throw new PosServiceError("order_already_paid");
    }
    const alreadyPaid = await this.record.remainingFor(input.shopId, order);
    const sum = rows.reduce((s, r) => s + r.amountSatang, 0);
    if (sum > alreadyPaid) {
      throw new PosServiceError("overpay");
    }
    const created: OrderPayment[] = [];
    let current = order;
    let fullyPaid = false;
    for (const [idx, r] of rows.entries()) {
      const res = await this.record.execute({
        shopId: input.shopId,
        orderId: input.orderId,
        method: r.method,
        amountSatang: r.amountSatang,
        reference: r.reference,
        performedBy: input.performedBy,
        idempotencyKey: prefix ? `${prefix}:${idx}` : null,
        now: input.now,
      });
      created.push(res.payment);
      current = res.order;
      fullyPaid = res.fullyPaid;
    }
    return { order: current, payments: created, fullyPaid };
  }
}
