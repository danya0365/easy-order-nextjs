import type { OrderStatus, OrderWithItems } from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";

/** Allowed forward transitions; any open order can also be cancelled. */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

/** Move an order along the queue (pending→preparing→ready→completed) or cancel it. */
export class AdvanceOrderStatusUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    /** Optional: cancelling an unpaid credit bill must reverse its charge. */
    private readonly credit?: ICustomerCreditRepository,
  ) {}

  async execute(
    shopId: string,
    orderId: string,
    to: OrderStatus,
  ): Promise<OrderWithItems> {
    const order = await this.orders.findById(shopId, orderId);
    if (!order) throw new Error("ไม่พบออเดอร์ในร้านนี้");
    if (!NEXT[order.status].includes(to)) {
      throw new Error("เปลี่ยนสถานะออเดอร์ไม่ได้");
    }
    const updated = await this.orders.setStatus(shopId, orderId, to);

    // A cancelled credit order is no longer owed: reverse the charge with an
    // `adjust` row (idempotent) so the account balance stays truthful.
    if (to === "cancelled" && this.credit && order.paymentMethod === "tab") {
      if (order.customerId && order.paymentStatus === "unpaid") {
        // Reverse only the credit portion (deposit paid at the counter stays
        // with the shop; refunding it is a separate manual decision).
        const creditCharged = order.totalSatang - order.depositSatang;
        if (creditCharged > 0) {
          await this.credit.appendEntry({
            shopId,
            customerId: order.customerId,
            kind: "adjust",
            amountSatang: -creditCharged,
            orderId,
            idempotencyKey: `cancel:${orderId}`,
            note: `ยกเลิกออเดอร์ #${order.orderNo}`,
          });
        }
      }
    }

    return updated;
  }
}
