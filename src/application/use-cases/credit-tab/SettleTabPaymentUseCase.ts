import type {
  CreditLedgerEntry,
  CustomerCreditAccount,
  OrderWithItems,
  TabPayment,
  TabPaymentMethod,
} from "@/src/domain/entities";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { applySettlementToCredit } from "@/src/domain/services/credit-tab";

export interface SettleTabPaymentInput {
  shopId: string;
  customerId: string;
  /** Amount received now (satang) — may be less than the outstanding total. */
  amountSatang: number;
  method: TabPaymentMethod;
  note?: string | null;
  performedBy: string;
}

export interface SettleTabPaymentResult {
  payment: TabPayment;
  account: CustomerCreditAccount;
  /** Bills that became fully paid by this settlement. */
  closedOrderIds: string[];
  /** Part of the receipt that could not be allocated (should stay 0). */
  unallocatedSatang: number;
  /** True when this settlement triggered an automatic credit-limit increase. */
  autoIncreased: boolean;
}

/**
 * Record money received against a credit account and apply it to the oldest
 * bills first (FIFO). A bill that reaches its total flips to `paid`, which is
 * also when loyalty points are earned.
 *
 * Accepting money is always allowed (even for a suspended account) — the shop
 * must be able to collect. Paying the account down to zero re-activates it.
 */
export class SettleTabPaymentUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly credit: ICustomerCreditRepository,
    private readonly earnPoints?: EarnPointsFromOrderUseCase,
  ) {}

  async execute(input: SettleTabPaymentInput): Promise<SettleTabPaymentResult> {
    const account = await this.credit.findAccount(input.shopId, input.customerId);
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");

    const amount = Math.floor(input.amountSatang);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("จำนวนเงินที่รับต้องมากกว่า 0");
    }

    const bills = await this.credit.listOpenBills(
      input.shopId,
      input.customerId,
    );
    const owed = bills.reduce((s, b) => s + b.outstandingSatang, 0);
    if (owed <= 0) throw new Error("ไม่มีบิลค้างชำระ");
    if (amount > owed) throw new Error("ยอดรับเงินเกินยอดค้างชำระ");

    const payment = await this.credit.createPayment({
      shopId: input.shopId,
      customerId: input.customerId,
      amountSatang: amount,
      method: input.method,
      note: input.note ?? null,
      performedBy: input.performedBy,
    });

    let remaining = amount;
    const closedOrderIds: string[] = [];
    for (const bill of bills) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, bill.outstandingSatang);
      const applied = await this.applyAllocation(
        input,
        payment.id,
        bill.orderId,
        take,
      );
      if (!applied) continue;
      remaining -= take;
      if (take >= bill.outstandingSatang) {
        const paid = await this.orders.markPaid(input.shopId, bill.orderId);
        closedOrderIds.push(bill.orderId);
        await this.tryEarn(paid);
      }
    }

    let updated = await this.credit.findAccount(input.shopId, input.customerId);
    if (!updated) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    // Debt cleared → give the credit line back automatically.
    if (updated.status === "suspended" && updated.outstandingSatang <= 0) {
      updated = await this.credit.updateAccount(input.shopId, input.customerId, {
        status: "active",
        suspendedAt: null,
        suspendedReason: null,
      });
    }

    // On-time streak / optional auto limit increase, based on the bills this
    // settlement fully closed (overdue flags were computed when it started).
    const closed = new Set(closedOrderIds);
    const closedBills = bills.filter((b) => closed.has(b.orderId));
    const lateClosedBills = closedBills.filter((b) => b.overdue).length;
    const onTimeClosedBills = closedBills.length - lateClosedBills;
    const auto = applySettlementToCredit({
      autoIncreaseEnabled: updated.autoIncreaseEnabled,
      creditLimitSatang: updated.creditLimitSatang,
      onTimeStreak: updated.onTimeStreak,
      onTimeClosedBills,
      lateClosedBills,
    });
    if (auto.increased || auto.onTimeStreak !== updated.onTimeStreak) {
      updated = await this.credit.updateAccount(input.shopId, input.customerId, {
        ...(auto.increased ? { creditLimitSatang: auto.creditLimitSatang } : {}),
        onTimeStreak: auto.onTimeStreak,
      });
    }

    return {
      payment,
      account: updated,
      closedOrderIds,
      unallocatedSatang: remaining,
      autoIncreased: auto.increased,
    };
  }

  private async applyAllocation(
    input: SettleTabPaymentInput,
    paymentId: string,
    orderId: string,
    amountSatang: number,
  ): Promise<boolean> {
    const { applied } = await this.credit.appendEntry({
      shopId: input.shopId,
      customerId: input.customerId,
      kind: "payment",
      amountSatang: -amountSatang,
      orderId,
      paymentId,
      idempotencyKey: `pay:${paymentId}:${orderId}`,
      note: input.note ?? null,
      actorUserId: input.performedBy,
    });
    return applied;
  }

  private async tryEarn(order: OrderWithItems): Promise<void> {
    if (!this.earnPoints) return;
    try {
      await this.earnPoints.execute(order);
    } catch {
      // Loyalty must never block collecting money.
    }
  }
}

/**
 * Undo a payment that was recorded by mistake. Every allocation is reversed
 * with an `adjust` row, affected bills reopen, and the payment row is voided
 * (never deleted). Points already awarded stay with the customer.
 */
export class VoidTabPaymentUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly credit: ICustomerCreditRepository,
  ) {}

  async execute(
    shopId: string,
    paymentId: string,
    voidedBy: string,
    reason: string | null,
  ): Promise<{ payment: TabPayment; reversed: CreditLedgerEntry[] }> {
    const payment = await this.credit.findPayment(shopId, paymentId);
    if (!payment) throw new Error("ไม่พบรายการรับเงิน");
    if (payment.voidedAt) throw new Error("รายการนี้ถูกยกเลิกแล้ว");

    const entries = await this.credit.listEntriesByPayment(shopId, paymentId);
    const reversed: CreditLedgerEntry[] = [];
    const affected = new Set<string>();
    for (const e of entries) {
      if (e.kind !== "payment" || e.amountSatang >= 0) continue;
      const { entry } = await this.credit.appendEntry({
        shopId,
        customerId: payment.customerId,
        kind: "adjust",
        amountSatang: -e.amountSatang,
        orderId: e.orderId,
        paymentId,
        idempotencyKey: `void:${paymentId}:${e.orderId ?? e.id}`,
        note: reason ?? "ยกเลิกรับเงิน",
        actorUserId: voidedBy,
      });
      if (entry) reversed.push(entry);
      if (e.orderId) affected.add(e.orderId);
    }

    const voided = await this.credit.voidPayment(shopId, paymentId, voidedBy, reason);
    if (!voided) throw new Error("ยกเลิกรับเงินไม่ได้ (อาจถูกยกเลิกแล้ว)");

    // Bills that no longer have enough money recorded must reopen.
    if (affected.size > 0) {
      const open = await this.credit.listOpenBills(shopId, payment.customerId);
      for (const bill of open) {
        if (affected.has(bill.orderId)) {
          await this.orders.markUnpaid(shopId, bill.orderId);
        }
      }
    }

    return { payment: voided, reversed };
  }
}

/** Write off what a bill still owes (debt become bad debt) and reopen nothing. */
export class WriteOffTabBillUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly credit: ICustomerCreditRepository,
  ) {}

  async execute(input: {
    shopId: string;
    customerId: string;
    orderId: string;
    performedBy: string;
    reason?: string | null;
  }): Promise<{ account: CustomerCreditAccount; entry: CreditLedgerEntry | null }> {
    const bills = await this.credit.listOpenBills(
      input.shopId,
      input.customerId,
    );
    const bill = bills.find((b) => b.orderId === input.orderId);
    if (!bill || bill.outstandingSatang <= 0) {
      throw new Error("ไม่พบบิลที่ยังมียอดค้าง");
    }
    const order = await this.orders.findById(input.shopId, input.orderId);
    if (!order) throw new Error("ไม่พบออเดอร์ในร้านนี้");

    const { entry } = await this.credit.appendEntry({
      shopId: input.shopId,
      customerId: input.customerId,
      kind: "writeoff",
      amountSatang: -bill.outstandingSatang,
      orderId: bill.orderId,
      idempotencyKey: `writeoff:${bill.orderId}`,
      note: input.reason?.trim() || "ตัดหนี้สูญ",
      actorUserId: input.performedBy,
    });

    const account = await this.credit.findAccount(
      input.shopId,
      input.customerId,
    );
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    return { account, entry };
  }
}
