import type {
  OrderLineKind,
  OrderLineOption,
  OrderPayment,
  OrderPaymentMethod,
  OrderPaymentTenderMethod,
  OrderSaleType,
  OrderWithItems,
} from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IOrderRepository } from "@/src/application/repositories/IOrderRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import type { IMenuOptionRepository } from "@/src/application/repositories/IMenuOptionRepository";
import type { IPlatformSettingsRepository } from "@/src/application/repositories/IPlatformSettingsRepository";
import type { IProductRepository } from "@/src/application/repositories/IProductRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { IPosShiftRepository } from "@/src/application/repositories/IPosShiftRepository";
import type { IOrderPaymentRepository } from "@/src/application/repositories/IOrderPaymentRepository";
import type { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { normalizePhone, isValidThaiPhone } from "@/src/domain/services/phone";
import {
  menuOptionsEffective,
  resolveOptionSelection,
} from "@/src/domain/services/menu-options";
import { activeBonusPoints } from "@/src/domain/services/menu-item-bonus";
import { isRetailEffective } from "@/src/domain/services/retail";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { calculatePrintPrice } from "@/src/domain/services/print-pricing";
import { tabDecision, tabDueAt } from "@/src/domain/services/credit-tab";
import { resolvePrintPricingRule } from "@/src/application/use-cases/print/SetPrintPricingUseCase";
import { PosServiceError } from "./pos-errors";

export interface MixedCartLineInput {
  menuItemId?: string;
  productId?: string;
  quantity: number;
  optionChoiceIds?: string[];
}

export interface CheckoutTenderInput {
  method: OrderPaymentTenderMethod;
  amountSatang: number;
  reference?: string | null;
}

export interface CheckoutMixedBillInput {
  shopId: string;
  cart: MixedCartLineInput[];
  /** Existing unpaid print jobs to fold into this bill. */
  printJobIds?: string[];
  /** Ended, unsettled rental sessions to fold into this bill. */
  rentalSessionIds?: string[];
  /** Primary method when `payments` is omitted (or the single tender). */
  paymentMethod: OrderPaymentMethod;
  /** Split tenders; when omitted a single tender for the full total is used. */
  payments?: CheckoutTenderInput[];
  note?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  discountSatang?: number;
  performedBy?: string | null;
  /** Client-generated key to make retried checkouts idempotent. */
  idempotencyKey?: string | null;
  now?: Date;
}

export interface CheckoutMixedBillResult {
  order: OrderWithItems;
  payments: OrderPayment[];
}

const MAX_QTY_PER_LINE = 99;
const MAX_LINES = 50;
const TENDER_METHODS: OrderPaymentTenderMethod[] = [
  "cash",
  "promptpay_qr",
  "tab",
  "transfer",
];

interface DraftLine {
  menuItemId: string | null;
  lineKind: OrderLineKind;
  refId: string | null;
  metadata: Record<string, unknown> | null;
  nameSnapshot: string;
  unitPriceSatang: number;
  quantity: number;
  bonusPointsSnapshot: number;
  options: OrderLineOption[];
}

/**
 * Unified POS checkout: menu items + retail products + existing print jobs +
 * ended rental sessions in ONE universal order. All prices come from the DB;
 * the client only sends ids/quantities/tenders. Split payment is recorded as
 * append-only order_payments rows; tab-only bills go to the credit ledger.
 */
export class CheckoutMixedBillUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly orders: IOrderRepository,
    private readonly items: IMenuItemRepository,
    private readonly products: IProductRepository,
    private readonly customers: ICustomerRepository,
    private readonly printJobs: IPrintJobRepository,
    private readonly printPricing: IPrintPricingRepository,
    private readonly rental: IRentalRepository,
    private readonly shifts: IPosShiftRepository,
    private readonly payments: IOrderPaymentRepository,
    private readonly menuOptions?: IMenuOptionRepository,
    private readonly platformSettings?: IPlatformSettingsRepository,
    private readonly credit?: ICustomerCreditRepository,
    private readonly earnPoints?: EarnPointsFromOrderUseCase,
  ) {}

  async execute(
    input: CheckoutMixedBillInput,
  ): Promise<CheckoutMixedBillResult> {
    const now = input.now ?? new Date();
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PosServiceError("invalid_input");

    const cart = (input.cart ?? []).filter((l) => l.quantity > 0);
    const printJobIds = [...new Set(input.printJobIds ?? [])];
    const rentalSessionIds = [...new Set(input.rentalSessionIds ?? [])];
    if (cart.length > MAX_LINES) throw new PosServiceError("invalid_input");
    if (
      cart.length === 0 &&
      printJobIds.length === 0 &&
      rentalSessionIds.length === 0
    ) {
      throw new PosServiceError("empty_cart");
    }

    // Idempotency: a retried checkout with the same key returns the first order.
    const idem = input.idempotencyKey?.trim() || null;
    if (idem) {
      const prior = await this.payments.findPaymentByIdempotencyKey(
        input.shopId,
        `${idem}:0`,
      );
      if (prior) {
        const existing = await this.orders.findById(
          input.shopId,
          prior.orderId,
        );
        if (existing) {
          const rows = await this.payments.listActivePaymentsByOrder(
            input.shopId,
            existing.id,
          );
          return { order: existing, payments: rows };
        }
      }
    }

    const menuCart = cart.filter((l) => !l.productId && !!l.menuItemId);
    const productCart = cart.filter((l) => !!l.productId);
    for (const line of cart) {
      if (line.productId && line.menuItemId) {
        throw new PosServiceError("invalid_input");
      }
      if (!line.productId && !line.menuItemId) {
        throw new PosServiceError("invalid_input");
      }
    }
    if (productCart.length > 0) {
      if (!isRetailEffective(shop)) {
        throw new PosServiceError("module_disabled");
      }
    }
    if (printJobIds.length > 0 && !isPrintEffective(shop)) {
      throw new PosServiceError("module_disabled");
    }
    if (rentalSessionIds.length > 0 && !isRentalEffective(shop)) {
      throw new PosServiceError("module_disabled");
    }

    let optionsOn = false;
    if (this.menuOptions && this.platformSettings) {
      const settings = await this.platformSettings.get();
      optionsOn = menuOptionsEffective(
        settings.menuOptionsEnabled,
        shop.menuOptionsAllowedByAdmin,
      );
    }
    const groupMap = new Map<
      string,
      import("@/src/domain/entities").MenuOptionGroup[]
    >();
    if (optionsOn && this.menuOptions && menuCart.length > 0) {
      const ids = [
        ...new Set(
          menuCart.map((l) => l.menuItemId).filter((x): x is string => !!x),
        ),
      ];
      for (const g of await this.menuOptions.listByItems(input.shopId, ids)) {
        const list = groupMap.get(g.menuItemId) ?? [];
        list.push(g);
        groupMap.set(g.menuItemId, list);
      }
    }

    const lines: DraftLine[] = [];
    for (const line of menuCart) {
      if (!Number.isInteger(line.quantity) || line.quantity < 1) {
        throw new PosServiceError("invalid_input");
      }
      if (line.quantity > MAX_QTY_PER_LINE) {
        throw new PosServiceError("invalid_input");
      }
      const item = await this.items.findById(line.menuItemId!);
      if (!item || item.shopId !== input.shopId) {
        throw new PosServiceError("menu_not_found");
      }
      if (!item.isAvailable) throw new PosServiceError("menu_unavailable");
      const resolved = optionsOn
        ? resolveOptionSelection(
            item.name,
            groupMap.get(item.id) ?? [],
            line.optionChoiceIds ?? [],
          )
        : { deltaSatang: 0, options: [] };
      lines.push({
        menuItemId: item.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: item.name,
        unitPriceSatang: item.priceSatang + resolved.deltaSatang,
        quantity: line.quantity,
        bonusPointsSnapshot: activeBonusPoints(item, now),
        options: resolved.options,
      });
    }

    for (const line of productCart) {
      if (!Number.isInteger(line.quantity) || line.quantity < 1) {
        throw new PosServiceError("invalid_input");
      }
      if (line.quantity > MAX_QTY_PER_LINE) {
        throw new PosServiceError("invalid_input");
      }
      const product = await this.products.findById(
        input.shopId,
        line.productId!,
      );
      if (!product || product.shopId !== input.shopId) {
        throw new PosServiceError("product_not_found");
      }
      if (!product.isActive) throw new PosServiceError("product_inactive");
      if (product.trackStock && product.stockQty < line.quantity) {
        throw new PosServiceError("out_of_stock");
      }
      lines.push({
        menuItemId: null,
        lineKind: "product",
        refId: product.id,
        metadata: {
          sku: product.sku,
          barcode: product.barcode,
          unit: product.unit,
        },
        nameSnapshot: product.name,
        unitPriceSatang: product.priceSatang,
        quantity: line.quantity,
        bonusPointsSnapshot: 0,
        options: [],
      });
    }

    const printJobIdsClaimed: string[] = [];
    for (const jobId of printJobIds) {
      const job = await this.printJobs.findById(jobId);
      if (
        !job ||
        job.shopId !== input.shopId ||
        job.paymentStatus === "paid" ||
        job.status === "cancelled" ||
        job.pageCount <= 0
      ) {
        throw new PosServiceError("print_job_invalid");
      }
      let pricedJob = job;
      if (!job.quoteLockedAt) {
        const rule = await resolvePrintPricingRule(this.printPricing, shop.id);
        const quote = calculatePrintPrice(job, rule);
        pricedJob = await this.printJobs.updateQuote(job.id, {
          pageCount: quote.pageCount,
          priceSatang: quote.totalSatang,
          quoteLockedAt: now.toISOString(),
        });
      }
      if (pricedJob.priceSatang <= 0) {
        throw new PosServiceError("print_job_invalid");
      }
      lines.push({
        menuItemId: null,
        lineKind: "print",
        refId: pricedJob.id,
        metadata: {
          code: pricedJob.code,
          pages: pricedJob.pageCount,
          pageCount: pricedJob.pageCount,
          copies: pricedJob.copies,
          colorMode: pricedJob.colorMode,
          paperSize: pricedJob.paperSize,
          sided: pricedJob.sided,
          priceSatang: pricedJob.priceSatang,
        },
        nameSnapshot: `พิมพ์เอกสาร ${pricedJob.code} (${pricedJob.pageCount} หน้า × ${pricedJob.copies} ชุด)`,
        unitPriceSatang: pricedJob.priceSatang,
        quantity: 1,
        bonusPointsSnapshot: 0,
        options: [],
      });
      printJobIdsClaimed.push(pricedJob.id);
    }

    for (const sessionId of rentalSessionIds) {
      const session = await this.rental.findSessionById(input.shopId, sessionId);
      if (
        !session ||
        session.shopId !== input.shopId ||
        session.status !== "ended" ||
        session.orderId
      ) {
        throw new PosServiceError("rental_session_invalid");
      }
      const resource = await this.rental.findResourceById(
        input.shopId,
        session.resourceId,
      );
      const resourceName = resource?.name ?? "เครื่องให้เช่า";
      const chargeSatang = Math.max(0, session.chargeSatang ?? 0);
      lines.push({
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
        bonusPointsSnapshot: 0,
        options: [],
      });
    }

    if (lines.length === 0) throw new PosServiceError("empty_cart");

    const subtotalSatang = lines.reduce(
      (s, l) => s + l.unitPriceSatang * l.quantity,
      0,
    );
    const discountSatang = input.discountSatang ?? 0;
    if (
      !Number.isInteger(discountSatang) ||
      discountSatang < 0 ||
      discountSatang > subtotalSatang
    ) {
      throw new PosServiceError("invalid_input");
    }
    const totalSatang = subtotalSatang - discountSatang;

    // Customer identity (optional; tab requires a credit account).
    const customerName = input.customerName?.trim() || null;
    if (customerName && customerName.length > 80) {
      throw new PosServiceError("invalid_input");
    }
    let customerId: string | null = null;
    let customerPhone: string | null = null;
    if (input.customerPhone?.trim()) {
      const phone = normalizePhone(input.customerPhone);
      if (!isValidThaiPhone(phone)) throw new PosServiceError("invalid_input");
      const customer = await this.customers.findOrCreate(
        input.shopId,
        phone,
        customerName,
      );
      if (customer.blockedAt) throw new PosServiceError("invalid_input");
      customerId = customer.id;
      customerPhone = phone;
    }

    // Resolve tenders.
    const rawTenders: CheckoutTenderInput[] =
      input.payments && input.payments.length > 0
        ? input.payments
        : totalSatang > 0
          ? [
              {
                method:
                  input.paymentMethod === "mixed"
                    ? "cash"
                    : (input.paymentMethod as OrderPaymentTenderMethod),
                amountSatang: totalSatang,
              },
            ]
          : [];
    if (totalSatang > 0 && rawTenders.length === 0) {
      throw new PosServiceError("payment_mismatch");
    }
    const tenders = rawTenders.map((t) => ({
      method: t.method,
      amountSatang: Number(t.amountSatang),
      reference: t.reference?.trim() || null,
    }));
    for (const t of tenders) {
      if (!TENDER_METHODS.includes(t.method)) {
        throw new PosServiceError("invalid_input");
      }
      if (!Number.isInteger(t.amountSatang) || t.amountSatang <= 0) {
        throw new PosServiceError("invalid_input");
      }
    }
    const tenderSum = tenders.reduce((s, t) => s + t.amountSatang, 0);
    if (totalSatang > 0 && tenderSum !== totalSatang) {
      throw new PosServiceError("payment_mismatch");
    }
    const hasTab = tenders.some((t) => t.method === "tab");
    if (hasTab && tenders.length > 1) {
      throw new PosServiceError("tab_mixed_unsupported");
    }
    if (
      tenders.some((t) => t.method === "promptpay_qr") &&
      !shop.promptpayTarget
    ) {
      throw new PosServiceError("promptpay_unavailable");
    }

    const uniqueMethods = [...new Set(tenders.map((t) => t.method))];
    const orderPaymentMethod: OrderPaymentMethod =
      uniqueMethods.length > 1
        ? "mixed"
        : uniqueMethods[0] ??
          (input.paymentMethod === "mixed" ? "cash" : input.paymentMethod);

    let dueAt: string | null = null;
    if (hasTab) {
      if (!this.credit) throw new PosServiceError("tab_denied");
      if (!customerId) throw new PosServiceError("tab_denied");
      const account = await this.credit.findAccount(shop.id, customerId);
      const bills = account
        ? await this.credit.listOpenBills(shop.id, customerId, now)
        : [];
      const decision = tabDecision({
        account,
        orderTotalSatang: totalSatang,
        hasOverdueBill: bills.some((b) => b.overdue),
      });
      if (!decision.allowed || !account) {
        throw new PosServiceError("tab_denied");
      }
      dueAt = tabDueAt(now, account.dueDays);
    }

    const kinds = new Set(lines.map((l) => l.lineKind));
    const saleType: OrderSaleType =
      kinds.size > 1
        ? "mixed"
        : kinds.has("product")
          ? "retail"
          : kinds.has("print")
            ? "print"
            : kinds.has("rental")
              ? "rental"
              : "food";

    const shift = await this.shifts.findOpenByShop(input.shopId);

    const order = await this.orders.create({
      shopId: input.shopId,
      saleType,
      paymentMethod: orderPaymentMethod,
      note: input.note?.trim() || null,
      customerId,
      customerName,
      customerPhone,
      performedBy: input.performedBy ?? null,
      channel: "counter",
      fulfillmentType: "pickup",
      dueAt,
      discountSatang,
      shiftId: shift?.id ?? null,
      items: lines,
    });

    const createdPayments: OrderPayment[] = [];
    const attachedPrintJobs: string[] = [];
    const attachedRentalSessions: string[] = [];
    try {
      // Fold print jobs + rental sessions into this order exactly once.
      for (const jobId of printJobIdsClaimed) {
        const printMethod = (
          orderPaymentMethod === "tab"
            ? "tab"
            : orderPaymentMethod === "cash" ||
                orderPaymentMethod === "promptpay_qr"
              ? orderPaymentMethod
              : "cash"
        ) as "cash" | "promptpay_qr" | "tab";
        const claimed = await this.printJobs.claimPayment(jobId, {
          paymentMethod: printMethod,
          paidAt: now.toISOString(),
        });
        if (!claimed) throw new PosServiceError("print_job_invalid");
        attachedPrintJobs.push(jobId);
        await this.printJobs.attachOrder(jobId, order.id);
      }
      for (const sessionId of rentalSessionIds) {
        const linked = await this.rental.attachOrder(
          input.shopId,
          sessionId,
          order.id,
        );
        if (!linked) throw new PosServiceError("rental_session_invalid");
        attachedRentalSessions.push(sessionId);
      }

      for (const [idx, t] of tenders.entries()) {
        const key = idem ? `${idem}:${idx}` : `pos:${order.id}:${idx}`;
        const row = await this.payments.createPayment({
          shopId: input.shopId,
          orderId: order.id,
          method: t.method,
          amountSatang: t.amountSatang,
          shiftId: shift?.id ?? null,
          reference: t.reference,
          performedBy: input.performedBy ?? null,
          idempotencyKey: key,
          createdAt: now.toISOString(),
        });
        if (!row) {
          // Concurrent duplicate submit with the same idempotency key.
          if (idem) {
            const prior = await this.payments.findPaymentByIdempotencyKey(
              input.shopId,
              `${idem}:0`,
            );
            if (prior && prior.orderId !== order.id) {
              throw new PosServiceError("order_already_paid");
            }
          }
          throw new PosServiceError("invalid_input");
        }
        createdPayments.push(row);
      }

      let finalOrder: OrderWithItems;
      const hasMenuLine = lines.some((l) => l.lineKind === "menu");
      if (hasTab) {
        if (this.credit && customerId && totalSatang > 0) {
          await this.credit.appendEntry({
            shopId: input.shopId,
            customerId,
            kind: "charge",
            amountSatang: totalSatang,
            orderId: order.id,
            idempotencyKey: `charge:${order.id}`,
            note: `ลงบัญชีออเดอร์ #${order.orderNo}`,
            actorUserId: input.performedBy ?? null,
          });
        }
        finalOrder = await this.orders.setStatus(
          input.shopId,
          order.id,
          hasMenuLine ? "pending" : "completed",
        );
      } else {
        const paidOrder = await this.orders.markPaid(input.shopId, order.id);
        finalOrder = hasMenuLine
          ? paidOrder
          : await this.orders.setStatus(
              input.shopId,
              order.id,
              "completed",
            );
        await this.tryEarn(finalOrder);
        finalOrder =
          (await this.orders.findById(input.shopId, order.id)) ?? finalOrder;
      }

      return { order: finalOrder ?? order, payments: createdPayments };
    } catch (e) {
      // Roll back module attachments, void any tenders already recorded, and
      // cancel the half-built order.
      for (const p of createdPayments) {
        await this.payments
          .voidPayment(input.shopId, p.id, {
            voidedBy: input.performedBy ?? null,
            voidReason: "checkout_rollback",
          })
          .catch(() => {});
      }
      for (const [idx, line] of lines.entries()) {
        if (line.lineKind !== "product" || !line.refId) continue;
        const product = await this.products
          .findById(input.shopId, line.refId)
          .catch(() => null);
        if (!product?.trackStock) continue;
        await this.products
          .adjustStock({
            shopId: input.shopId,
            productId: line.refId,
            type: "return",
            qtyDelta: line.quantity,
            note: `คืนสต็อกจากการออกบิลล้มเหลว #${order.orderNo}`,
            performedBy: input.performedBy ?? null,
            idempotencyKey: `rollback:${order.id}:${idx}`,
          })
          .catch(() => {});
      }
      for (const jobId of attachedPrintJobs) {
        await this.printJobs.revertClaim(jobId).catch(() => {});
      }
      for (const sessionId of attachedRentalSessions) {
        await this.rental
          .detachOrder(input.shopId, sessionId, order.id)
          .catch(() => {});
      }
      await this.orders
        .setStatus(input.shopId, order.id, "cancelled")
        .catch(() => {});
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
