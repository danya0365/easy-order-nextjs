import type {
  DailyReport,
  DailyReportLineKindRow,
  DailyReportPaymentRow,
  DailyReportSaleTypeRow,
  OrderLineKind,
  OrderPaymentTenderMethod,
  OrderSaleType,
} from "@/src/domain/entities";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import {
  creditDayOf,
  creditDayWindow,
} from "@/src/domain/services/credit";

export interface GetDailyReportInput {
  shopId: string;
  /** "YYYY-MM-DD" (Asia/Bangkok); defaults to today. */
  date?: string | null;
  now?: Date;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Daily Z-report for one Asia/Bangkok calendar day: sales split by sale_type /
 * line_kind, tender mix, refunds, cash drawer movement and shifts opened.
 */
export class GetDailyReportUseCase {
  constructor(
    private readonly orders: IOrderRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly shifts: IPosShiftRepository,
  ) {}

  async execute(input: GetDailyReportInput): Promise<DailyReport> {
    const now = input.now ?? new Date();
    const date =
      input.date && YMD_RE.test(input.date)
        ? input.date
        : creditDayOf(now, "00:00");
    const { start, end } = creditDayWindow(date, "00:00");
    const fromISO = start.toISOString();
    const toISO = end.toISOString();

    const [orders, payments, refunds, allShifts] = await Promise.all([
      this.orders.listByCreatedRange(input.shopId, fromISO, toISO),
      this.payments.listPaymentsBetween(input.shopId, fromISO, toISO),
      this.payments.listRefundsBetween(input.shopId, fromISO, toISO),
      this.shifts.listByShop(input.shopId, 100),
    ]);
    const shifts = allShifts.filter(
      (s) => s.openedAt >= fromISO && s.openedAt < toISO,
    );

    const paidOrderIds = new Set(payments.map((p) => p.orderId));
    const refundedOrderIds = new Set(refunds.map((r) => r.orderId));
    // Include cancelled bills only when money actually moved (paid/refunded).
    const salesOrders = orders.filter(
      (o) =>
        o.status !== "cancelled" ||
        paidOrderIds.has(o.id) ||
        refundedOrderIds.has(o.id),
    );

    const saleTypeMap = new Map<
      OrderSaleType,
      { orders: number; revenueSatang: number }
    >();
    const lineKindMap = new Map<
      OrderLineKind,
      { quantity: number; revenueSatang: number }
    >();
    let grossSalesSatang = 0;
    let discountSatang = 0;
    let paidOrders = 0;
    for (const o of salesOrders) {
      grossSalesSatang += o.totalSatang;
      discountSatang += o.discountSatang ?? 0;
      if (o.paymentStatus === "paid") paidOrders++;
      const st = saleTypeMap.get(o.saleType) ?? {
        orders: 0,
        revenueSatang: 0,
      };
      st.orders += 1;
      st.revenueSatang += o.totalSatang;
      saleTypeMap.set(o.saleType, st);
      for (const it of o.items) {
        const lk = lineKindMap.get(it.lineKind) ?? {
          quantity: 0,
          revenueSatang: 0,
        };
        lk.quantity += it.quantity;
        lk.revenueSatang += it.lineTotalSatang;
        lineKindMap.set(it.lineKind, lk);
      }
    }

    const methodMap = new Map<
      OrderPaymentTenderMethod,
      { count: number; amountSatang: number }
    >();
    for (const p of payments) {
      const m = methodMap.get(p.method) ?? { count: 0, amountSatang: 0 };
      m.count += 1;
      m.amountSatang += p.amountSatang;
      methodMap.set(p.method, m);
    }
    // Legacy fallback: paid orders created before order_payments existed.
    for (const o of salesOrders) {
      if (paidOrderIds.has(o.id)) continue;
      if (o.paymentStatus !== "paid") continue;
      if (o.paymentMethod === "tab" || o.paymentMethod === "mixed") continue;
      const m = methodMap.get(o.paymentMethod) ?? {
        count: 0,
        amountSatang: 0,
      };
      m.count += 1;
      m.amountSatang += o.totalSatang;
      methodMap.set(o.paymentMethod, m);
    }

    const refundsSatang = refunds.reduce((s, r) => s + r.amountSatang, 0);
    const cashInSatang = payments
      .filter((p) => p.method === "cash")
      .reduce((s, p) => s + p.amountSatang, 0);
    const cashRefundSatang = refunds
      .filter((r) => r.method === "cash")
      .reduce((s, r) => s + r.amountSatang, 0);

    const bySaleType: DailyReportSaleTypeRow[] = [...saleTypeMap.entries()]
      .map(([saleType, v]) => ({ saleType, ...v }))
      .sort((a, b) => b.revenueSatang - a.revenueSatang);
    const byLineKind: DailyReportLineKindRow[] = [...lineKindMap.entries()]
      .map(([lineKind, v]) => ({ lineKind, ...v }))
      .sort((a, b) => b.revenueSatang - a.revenueSatang);
    const byPaymentMethod: DailyReportPaymentRow[] = [...methodMap.entries()]
      .map(([method, v]) => ({ method, ...v }))
      .sort((a, b) => b.amountSatang - a.amountSatang);

    return {
      date,
      fromISO,
      toISO,
      orderCount: salesOrders.length,
      paidOrders,
      unpaidOrders: salesOrders.length - paidOrders,
      grossSalesSatang,
      discountSatang,
      refundsSatang,
      netSalesSatang: grossSalesSatang - refundsSatang,
      bySaleType,
      byLineKind,
      byPaymentMethod,
      refunds,
      cashInSatang,
      cashRefundSatang,
      netCashSatang: cashInSatang - cashRefundSatang,
      shifts,
    };
  }
}
