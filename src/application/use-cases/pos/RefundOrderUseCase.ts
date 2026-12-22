import type {
  OrderPaymentTenderMethod,
  OrderRefund,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import { PosServiceError } from "./pos-errors";

const TENDER_METHODS: OrderPaymentTenderMethod[] = [
  "cash",
  "promptpay_qr",
  "tab",
  "transfer",
];

export interface RefundOrderInput {
  shopId: string;
  orderId: string;
  amountSatang: number;
  reason: string;
  method?: OrderPaymentTenderMethod;
  performedBy?: string | null;
  now?: Date;
}

export interface RefundOrderResult {
  refund: OrderRefund;
  order: OrderWithItems;
  refundedTotalSatang: number;
}

/**
 * Append a refund row for a paid bill. A full refund also cancels the order;
 * payment_status remains a derived summary. Cash refunds linked to an open
 * shift reduce the expected drawer cash.
 */
export class RefundOrderUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly shifts: IPosShiftRepository,
  ) {}

  async execute(input: RefundOrderInput): Promise<RefundOrderResult> {
    if (!Number.isInteger(input.amountSatang) || input.amountSatang <= 0) {
      throw new PosServiceError("invalid_input");
    }
    const reason = input.reason?.trim() || "";
    if (reason.length < 2 || reason.length > 300) {
      throw new PosServiceError("invalid_input");
    }
    const order = await this.orders.findById(input.shopId, input.orderId);
    if (!order) throw new PosServiceError("order_not_found");
    if (order.paymentStatus !== "paid") {
      throw new PosServiceError("order_not_paid");
    }
    const refunded = await this.payments.sumRefundsByOrder(
      input.shopId,
      order.id,
    );
    const refundable = order.totalSatang - refunded;
    if (input.amountSatang > refundable) {
      throw new PosServiceError("refund_exceeds");
    }
    let method = input.method;
    if (method === undefined) {
      method = TENDER_METHODS.includes(
        order.paymentMethod as OrderPaymentTenderMethod,
      )
        ? (order.paymentMethod as OrderPaymentTenderMethod)
        : "cash";
    }
    if (!TENDER_METHODS.includes(method)) {
      throw new PosServiceError("invalid_input");
    }
    const now = input.now ?? new Date();
    const shift = await this.shifts.findOpenByShop(input.shopId);
    const refund = await this.payments.createRefund({
      shopId: input.shopId,
      orderId: order.id,
      amountSatang: input.amountSatang,
      reason,
      method,
      shiftId: shift?.id ?? null,
      performedBy: input.performedBy ?? null,
      createdAt: now.toISOString(),
    });
    const refundedTotal = refunded + input.amountSatang;
    let updated = order;
    if (refundedTotal >= order.totalSatang && order.status !== "cancelled") {
      updated = await this.orders.setStatus(input.shopId, order.id, "cancelled");
    }
    return { refund, order: updated, refundedTotalSatang: refundedTotal };
  }
}
