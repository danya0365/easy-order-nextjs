import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import type {
  OrderWithItems,
  PrintJob,
  PrintPaymentMethod,
} from "@/src/domain/entities";
import { calculatePrintPrice } from "@/src/domain/services/print-pricing";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { tabDecision, tabDueAt } from "@/src/domain/services/credit-tab";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import { PrintServiceError } from "./print-member";

const PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

export interface MarkPrintJobPaidInput {
  shopId: string;
  jobId: string;
  /** Overrides the job's chosen method (e.g. staff collects cash instead). */
  paymentMethod?: PrintPaymentMethod;
  /** Operator who received the money (null for customer self-pay via tab). */
  performedBy?: string | null;
}

/**
 * Mark a print job paid exactly once, creating/linking the universal order:
 *   orders.sale_type = 'print'
 *   order_items.line_kind = 'print', ref_id = print_jobs.id
 *   metadata = specs + pages + price snapshot
 *
 * cash / promptpay_qr → order is marked paid + completed (loyalty earned).
 * tab → credit charge appended; the order stays paymentStatus='unpaid' as an
 * open credit bill until settled (points are earned on settlement).
 */
export class MarkPrintJobPaidUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly orders: IOrderRepository,
    private readonly pricing: IPrintPricingRepository,
    private readonly credit?: ICustomerCreditRepository,
    private readonly earnPoints?: EarnPointsFromOrderUseCase,
  ) {}

  async execute(input: MarkPrintJobPaidInput): Promise<PrintJob> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

    const job = await this.jobs.findById(input.jobId);
    if (!job) throw new PrintServiceError("not_found");
    if (job.shopId !== input.shopId) throw new PrintServiceError("forbidden");

    // Idempotent: a retried confirm returns the already-paid job.
    if (job.paymentStatus === "paid") return job;

    const method: PrintPaymentMethod =
      input.paymentMethod ?? job.paymentMethod ?? "cash";
    if (!(PAYMENT_METHODS as readonly string[]).includes(method)) {
      throw new PrintServiceError("invalid_input");
    }
    if (method === "promptpay_qr" && !shop.promptpayTarget) {
      throw new PrintServiceError("promptpay_unavailable");
    }
    if (job.status === "cancelled") {
      throw new PrintServiceError("invalid_transition");
    }
    if (job.pageCount <= 0) {
      throw new PrintServiceError("page_count_required");
    }

    // Price snapshot: use the locked quote; legacy jobs without one are quoted
    // from current rates before charging.
    let pricedJob = job;
    if (!job.quoteLockedAt) {
      const rule = await resolvePrintPricingRule(this.pricing, shop.id);
      const quote = calculatePrintPrice(job, rule);
      pricedJob = await this.jobs.updateQuote(job.id, {
        pageCount: quote.pageCount,
        priceSatang: quote.totalSatang,
        quoteLockedAt: new Date().toISOString(),
      });
    }
    const priceSatang = pricedJob.priceSatang;

    const now = new Date();
    let dueAt: string | null = null;
    if (method === "tab") {
      if (!this.credit) throw new PrintServiceError("tab_denied");
      if (!job.customerId) throw new PrintServiceError("tab_denied");
      const account = await this.credit.findAccount(shop.id, job.customerId);
      const bills = account
        ? await this.credit.listOpenBills(shop.id, job.customerId, now)
        : [];
      const decision = tabDecision({
        account,
        orderTotalSatang: priceSatang,
        hasOverdueBill: bills.some((b) => b.overdue),
      });
      if (!decision.allowed || !account) {
        throw new PrintServiceError("tab_denied");
      }
      dueAt = tabDueAt(now, account.dueDays);
    }

    const claimed = await this.jobs.claimPayment(job.id, {
      paymentMethod: method,
      paidAt: now.toISOString(),
    });
    if (!claimed) {
      // Another request won the race — return its result.
      const latest = await this.jobs.findById(job.id);
      return latest ?? job;
    }

    let order: OrderWithItems | null = null;
    try {
      order = await this.orders.create({
        shopId: shop.id,
        saleType: "print",
        paymentMethod: method,
        note: job.note ?? null,
        customerId: job.customerId,
        customerName: job.customerName,
        customerPhone: job.customerPhone,
        performedBy: input.performedBy ?? null,
        channel: job.customerId ? "online" : "counter",
        fulfillmentType: "pickup",
        dueAt,
        items: [
          {
            menuItemId: null,
            lineKind: "print",
            refId: job.id,
            metadata: {
              code: job.code,
              pages: job.pageCount,
              pageCount: job.pageCount,
              copies: job.copies,
              colorMode: job.colorMode,
              paperSize: job.paperSize,
              sided: job.sided,
              priceSatang,
            },
            nameSnapshot: `พิมพ์เอกสาร ${job.code} (${job.pageCount} หน้า × ${job.copies} ชุด)`,
            unitPriceSatang: priceSatang,
            quantity: 1,
          },
        ],
      });

      if (method === "tab") {
        if (this.credit && job.customerId && priceSatang > 0) {
          await this.credit.appendEntry({
            shopId: shop.id,
            customerId: job.customerId,
            kind: "charge",
            amountSatang: priceSatang,
            orderId: order.id,
            idempotencyKey: `charge:${order.id}`,
            note: `ลงบัญชีงานพิมพ์ ${job.code}`,
            actorUserId: input.performedBy ?? null,
          });
        }
        // The print is fulfilled via its queue; the order stays an open bill.
        order = await this.orders.setStatus(shop.id, order.id, "completed");
      } else {
        await this.orders.markPaid(shop.id, order.id);
        order = await this.orders.setStatus(shop.id, order.id, "completed");
        await this.tryEarn(order);
      }

      return await this.jobs.attachOrder(job.id, order.id);
    } catch (e) {
      await this.jobs.revertClaim(job.id).catch(() => {});
      if (order) {
        await this.orders
          .setStatus(shop.id, order.id, "cancelled")
          .catch(() => {});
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
