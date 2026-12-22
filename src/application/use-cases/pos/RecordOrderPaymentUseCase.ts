import type {
  OrderPayment,
  OrderPaymentMethod,
  OrderPaymentTenderMethod,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { PosServiceError } from "./pos-errors";

export type DirectTenderMethod = Extract<
  OrderPaymentTenderMethod,
  "cash" | "promptpay_qr" | "transfer"
>;

export interface RecordOrderPaymentInput {
  shopId: string;
  orderId: string;
  method: DirectTenderMethod;
  amountSatang: number;
  reference?: string | null;
  performedBy?: string | null;
  idempotencyKey?: string | null;
  now?: Date;
}

export interface RecordOrderPaymentResult {
  order: OrderWithItems;
  payment: OrderPayment;
  /** True once this payment brought the bill to fully paid. */
  fullyPaid: boolean;
}

/**
 * Add one tender to an existing bill (partial or full). When the active
 * payment total reaches the order total the order is marked paid (and moved to
 * completed when it has no kitchen/queue lines).
 */
export class RecordOrderPaymentUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly shifts: IPosShiftRepository,
    private readonly earnPoints?: EarnPointsFromOrderUseCase,
  ) {}

  async execute(
    input: RecordOrderPaymentInput,
  ): Promise<RecordOrderPaymentResult> {
    if (!Number.isInteger(input.amountSatang) || input.amountSatang <= 0) {
      throw new PosServiceError("invalid_input");
    }
    const order = await this.orders.findById(input.shopId, input.orderId);
    if (!order) throw new PosServiceError("order_not_found");
    if (order.status === "cancelled") {
      throw new PosServiceError("order_not_payable");
    }
    if (order.paymentMethod === "tab") {
      throw new PosServiceError("order_not_payable");
    }
    if (order.paymentStatus === "paid") {
      throw new PosServiceError("order_already_paid");
    }
    const now = input.now ?? new Date();
    const idem = input.idempotencyKey?.trim() || null;
    if (idem) {
      const prior = await this.payments.findPaymentByIdempotencyKey(
        input.shopId,
        idem,
      );
      if (prior) {
        const latest = await this.orders.findById(input.shopId, input.orderId);
        return {
          order: latest ?? order,
          payment: prior,
          fullyPaid: (latest ?? order).paymentStatus === "paid",
        };
      }
    }

    const priorActive = await this.payments.listActivePaymentsByOrder(
      input.shopId,
      order.id,
    );
    const already = priorActive.reduce((s, p) => s + p.amountSatang, 0);
    const remaining = order.totalSatang - already;
    if (remaining <= 0) {
      throw new PosServiceError("order_already_paid");
    }
    if (input.amountSatang > remaining) {
      throw new PosServiceError("overpay");
    }

    const shift = await this.shifts.findOpenByShop(input.shopId);
    const key =
      idem ??
      `pay:${order.id}:${now.getTime()}:${Math.random().toString(36).slice(2, 10)}`;
    const payment = await this.payments.createPayment({
      shopId: input.shopId,
      orderId: order.id,
      method: input.method,
      amountSatang: input.amountSatang,
      shiftId: shift?.id ?? null,
      reference: input.reference?.trim() || null,
      performedBy: input.performedBy ?? null,
      idempotencyKey: key,
      createdAt: now.toISOString(),
    });
    if (!payment) {
      const prior = await this.payments.findPaymentByIdempotencyKey(
        input.shopId,
        key,
      );
      if (prior) {
        const latest = await this.orders.findById(input.shopId, order.id);
        return {
          order: latest ?? order,
          payment: prior,
          fullyPaid: (latest ?? order).paymentStatus === "paid",
        };
      }
      throw new PosServiceError("invalid_input");
    }

    const uniqueMethods = [
      ...new Set([
        ...priorActive.map((p) => p.method),
        payment.method,
      ]),
    ];
    const nextMethod: OrderPaymentMethod =
      uniqueMethods.length > 1
        ? "mixed"
        : (uniqueMethods[0] ?? order.paymentMethod);
    let updated =
      nextMethod !== order.paymentMethod
        ? await this.orders.setPaymentMethod(input.shopId, order.id, nextMethod)
        : order;

    const fullyPaid = already + input.amountSatang >= order.totalSatang;
    if (fullyPaid) {
      updated = await this.orders.markPaid(input.shopId, order.id);
      const hasQueueLine = order.items.some((it) => it.lineKind === "menu");
      if (!hasQueueLine) {
        updated = await this.orders.setStatus(
          input.shopId,
          order.id,
          "completed",
        );
      }
      await this.tryEarn(updated);
    }
    return { order: updated, payment, fullyPaid };
  }

  /** Remaining unpaid balance of an order (total minus active payments). */
  async remainingFor(
    shopId: string,
    order: OrderWithItems,
  ): Promise<number> {
    const already = await this.payments.sumActivePaymentsByOrder(
      shopId,
      order.id,
    );
    return Math.max(0, order.totalSatang - already);
  }

  private async tryEarn(order: OrderWithItems): Promise<void> {
    if (!this.earnPoints) return;
    try {
      await this.earnPoints.execute(order);
    } catch {
      // Loyalty must never block payment confirmation.
    }
  }
}
