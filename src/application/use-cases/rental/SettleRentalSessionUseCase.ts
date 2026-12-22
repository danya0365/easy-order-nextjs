import type {
  OrderPaymentMethod,
  OrderWithItems,
  RentalSession,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { tabDecision, tabDueAt } from "@/src/domain/services/credit-tab";
import { RentalServiceError } from "./rental-errors";

const PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

export interface SettleRentalSessionInput {
  shopId: string;
  sessionId: string;
  paymentMethod?: OrderPaymentMethod;
  performedBy?: string | null;
  /** Server clock (tests may pin it). */
  now?: Date;
}

export interface SettleRentalSessionResult {
  session: RentalSession;
  order: OrderWithItems | null;
}

/**
 * Collect payment for a stopped session and create its universal order:
 *   orders.sale_type = 'rental'
 *   order_items.line_kind = 'rental', ref_id = rental_sessions.id
 *   metadata = resource + startedAt/endedAt/minutes/rate snapshot
 *
 * cash / promptpay_qr → order marked paid + completed (loyalty earned).
 * tab → credit charge appended; order stays paymentStatus='unpaid' as an open
 * credit bill until settled (points are earned on settlement).
 * Idempotent: once the session has an orderId, retries return that order.
 */
export class SettleRentalSessionUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly orders: IOrderRepository,
    private readonly credit?: ICustomerCreditRepository,
    private readonly earnPoints?: EarnPointsFromOrderUseCase,
  ) {}

  async execute(
    input: SettleRentalSessionInput,
  ): Promise<SettleRentalSessionResult> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const session = await this.rental.findSessionById(
      input.shopId,
      input.sessionId,
    );
    if (!session) throw new RentalServiceError("not_found");

    // Idempotent: return the order already linked to this session.
    if (session.orderId) {
      const order = await this.orders.findById(input.shopId, session.orderId);
      return { session, order };
    }
    if (session.status === "cancelled") {
      throw new RentalServiceError("invalid_transition");
    }
    if (session.status === "active") {
      throw new RentalServiceError("not_ended");
    }

    const method: OrderPaymentMethod = input.paymentMethod ?? "cash";
    if (!(PAYMENT_METHODS as readonly string[]).includes(method)) {
      throw new RentalServiceError("invalid_input");
    }
    if (method === "promptpay_qr" && !shop.promptpayTarget) {
      throw new RentalServiceError("promptpay_unavailable");
    }

    const chargeSatang = Math.max(0, session.chargeSatang ?? 0);
    const now = input.now ?? new Date();
    let dueAt: string | null = null;
    if (method === "tab") {
      if (!this.credit) throw new RentalServiceError("tab_denied");
      if (!session.customerId) throw new RentalServiceError("tab_denied");
      const account = await this.credit.findAccount(
        shop.id,
        session.customerId,
      );
      const bills = account
        ? await this.credit.listOpenBills(shop.id, session.customerId, now)
        : [];
      const decision = tabDecision({
        account,
        orderTotalSatang: chargeSatang,
        hasOverdueBill: bills.some((b) => b.overdue),
      });
      if (!decision.allowed || !account) {
        throw new RentalServiceError("tab_denied");
      }
      dueAt = tabDueAt(now, account.dueDays);
    }

    const resource = await this.rental.findResourceById(
      shop.id,
      session.resourceId,
    );
    const resourceName = resource?.name ?? "เครื่องให้เช่า";

    let order: OrderWithItems | null = null;
    let attached = false;
    try {
      order = await this.orders.create({
        shopId: shop.id,
        saleType: "rental",
        paymentMethod: method,
        note: session.note ?? null,
        customerId: session.customerId,
        customerName: session.customerName,
        customerPhone: session.customerPhone,
        performedBy: input.performedBy ?? null,
        channel: "counter",
        fulfillmentType: "pickup",
        dueAt,
        items: [
          {
            menuItemId: null,
            lineKind: "rental",
            refId: session.id,
            metadata: {
              sessionId: session.id,
              resourceId: session.resourceId,
              resourceName,
              startedAt: session.startedAt,
              endedAt: session.endedAt,
              plannedEndAt: session.plannedEndAt,
              minutes: session.durationMinutes ?? 0,
              durationMinutes: session.durationMinutes ?? 0,
              rateSatangPerHour: session.rateSnapshotSatang,
              overtimeRateSatangPerHour: session.overtimeRateSnapshotSatang,
              billingUnitMinutes: session.billingUnitMinutesSnapshot,
              minimumMinutes: session.minimumMinutesSnapshot,
              graceMinutes: session.graceMinutesSnapshot,
              chargeSatang,
            },
            nameSnapshot: `ค่าเช่า ${resourceName} (${session.durationMinutes ?? 0} นาที)`,
            unitPriceSatang: chargeSatang,
            quantity: 1,
          },
        ],
      });

      const linked = await this.rental.attachOrder(
        shop.id,
        session.id,
        order.id,
      );
      if (!linked) {
        // Another request settled the session first — discard our duplicate.
        await this.orders
          .setStatus(shop.id, order.id, "cancelled")
          .catch(() => {});
        const latest = await this.rental.findSessionById(
          shop.id,
          session.id,
        );
        const existing = latest?.orderId
          ? await this.orders.findById(shop.id, latest.orderId)
          : null;
        return { session: latest ?? session, order: existing };
      }
      attached = true;

      if (method === "tab") {
        if (this.credit && session.customerId && chargeSatang > 0) {
          await this.credit.appendEntry({
            shopId: shop.id,
            customerId: session.customerId,
            kind: "charge",
            amountSatang: chargeSatang,
            orderId: order.id,
            idempotencyKey: `charge:${order.id}`,
            note: `ลงบัญชีค่าเช่า ${resourceName}`,
            actorUserId: input.performedBy ?? null,
          });
        }
        order = await this.orders.setStatus(shop.id, order.id, "completed");
      } else {
        await this.orders.markPaid(shop.id, order.id);
        order = await this.orders.setStatus(shop.id, order.id, "completed");
        await this.tryEarn(order);
      }

      return { session: linked, order };
    } catch (e) {
      if (order) {
        await this.orders
          .setStatus(shop.id, order.id, "cancelled")
          .catch(() => {});
        if (attached) {
          await this.rental
            .detachOrder(shop.id, session.id, order.id)
            .catch(() => {});
        }
      }
      throw e;
    }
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
