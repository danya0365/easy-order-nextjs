"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireShopPermission } from "@/src/infrastructure/auth/session";
import { assertShopActive } from "@/src/infrastructure/auth/billing-guard";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { CheckoutMixedBillUseCase } from "@/src/application/use-cases/pos/CheckoutMixedBillUseCase";
import { RecordOrderPaymentUseCase } from "@/src/application/use-cases/pos/RecordOrderPaymentUseCase";
import { SplitPaymentUseCase } from "@/src/application/use-cases/pos/SplitPaymentUseCase";
import { RefundOrderUseCase } from "@/src/application/use-cases/pos/RefundOrderUseCase";
import {
  PosServiceError,
  type PosErrorCode,
} from "@/src/application/use-cases/pos/pos-errors";
import { CheckLowStockNotificationsUseCase } from "@/src/application/use-cases/retail/CheckLowStockNotificationsUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import type { OrderPaymentMethod } from "@/src/domain/entities";

export interface PosActionState {
  ok?: true;
  error?: string;
}

async function posErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("pos");
  if (e instanceof PosServiceError) {
    return t(`errors.${e.code as PosErrorCode}`);
  }
  return e instanceof Error ? e.message : t("errors.invalid_input");
}

function earnPointsUseCase() {
  return new EarnPointsFromOrderUseCase(
    container.shopRepository,
    container.loyaltyPointsSettingsRepository,
    container.loyaltyPointsBalanceRepository,
    container.loyaltyPointsTransactionRepository,
  );
}

function revalidatePos(orderId?: string) {
  revalidatePath("/shop/pos");
  revalidatePath("/shop/orders");
  if (orderId) {
    revalidatePath(`/shop/orders/${orderId}`);
    revalidatePath(`/shop/orders/${orderId}/receipt`);
  }
  revalidatePath("/shop/products");
  revalidatePath("/shop/products/movements");
  revalidatePath("/shop/print");
  revalidatePath("/shop/rental");
  revalidatePath("/shop/shifts");
  revalidatePath("/shop/reports/daily");
  revalidatePath("/shop/analytics");
}

const tenderSchema = z.object({
  method: z.enum(["cash", "promptpay_qr", "tab", "transfer"]),
  amountSatang: z.number().int().min(1).max(100_000_000),
  reference: z.string().trim().max(80).optional().nullable(),
});

const checkoutSchema = z.object({
  cart: z
    .array(
      z.object({
        menuItemId: z.string().min(1).optional(),
        productId: z.string().min(1).optional(),
        quantity: z.number().int().min(1).max(99),
        optionChoiceIds: z.array(z.string().min(1)).max(50).optional(),
      }),
    )
    .max(50),
  printJobIds: z.array(z.string().min(1)).max(30).optional(),
  rentalSessionIds: z.array(z.string().min(1)).max(30).optional(),
  paymentMethod: z.enum([
    "promptpay_qr",
    "cash",
    "tab",
    "mixed",
    "transfer",
  ]),
  payments: z.array(tenderSchema).max(6).optional(),
  note: z.string().trim().max(200).optional().nullable(),
  customerName: z.string().trim().max(80).optional().nullable(),
  customerPhone: z.string().trim().max(20).optional().nullable(),
  discountSatang: z.number().int().min(0).max(100_000_000).optional(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
});

export type PosCheckoutActionInput = z.infer<typeof checkoutSchema>;

export interface PosCheckoutActionResult extends PosActionState {
  orderId?: string;
  orderNo?: number;
  totalSatang?: number;
  paymentMethod?: OrderPaymentMethod;
}

/**
 * Unified POS checkout: mixed cart (menu + retail + print jobs + rental
 * sessions) with single, tab, or split tenders. All prices come from the DB.
 */
export async function posCheckoutAction(
  input: PosCheckoutActionInput,
): Promise<PosCheckoutActionResult> {
  const t = await getTranslations("pos");
  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_sell");
    await assertShopActive(shopId);
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `pos_checkout:${shopId}:${actor.id}`,
      limit: 300,
      windowMs: 10 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการชำระเงินที่เคาน์เตอร์ถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งออกบิลเกิน 300 ครั้งใน 10 นาที",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };

    const p = parsed.data;
    const result = await new CheckoutMixedBillUseCase(
      container.shopRepository,
      container.orderRepository,
      container.menuItemRepository,
      container.productRepository,
      container.customerRepository,
      container.printJobRepository,
      container.printPricingRepository,
      container.rentalRepository,
      container.posShiftRepository,
      container.orderPaymentRepository,
      container.menuOptionRepository,
      container.platformSettingsRepository,
      container.customerCreditRepository,
      earnPointsUseCase(),
    ).execute({
      shopId,
      cart: p.cart,
      printJobIds: p.printJobIds ?? [],
      rentalSessionIds: p.rentalSessionIds ?? [],
      paymentMethod: p.paymentMethod,
      payments: p.payments,
      note: p.note ?? null,
      customerName: p.customerName ?? null,
      customerPhone: p.customerPhone ?? null,
      discountSatang: p.discountSatang ?? 0,
      performedBy: actor.id,
      idempotencyKey: p.idempotencyKey ?? null,
    });

    if (p.cart.some((l) => !!l.productId)) {
      await new CheckLowStockNotificationsUseCase({
        products: container.productRepository,
        rateLimit: container.rateLimitRepository,
        notificationService: container.notificationService,
      }).execute(shopId);
    }

    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.posCheckout,
      targetType: "order",
      targetId: result.order.id,
      shopId,
      ip,
      metadata: {
        orderNo: result.order.orderNo,
        saleType: result.order.saleType,
        totalSatang: result.order.totalSatang,
        discountSatang: result.order.discountSatang,
        paymentMethod: result.order.paymentMethod,
        payments: result.payments.map((x) => ({
          method: x.method,
          amountSatang: x.amountSatang,
        })),
        printJobs: p.printJobIds ?? [],
        rentalSessions: p.rentalSessionIds ?? [],
      },
    });

    revalidatePos(result.order.id);
    return {
      ok: true,
      orderId: result.order.id,
      orderNo: result.order.orderNo,
      totalSatang: result.order.totalSatang,
      paymentMethod: result.order.paymentMethod,
    };
  } catch (e) {
    return { error: await posErrorMessage(e) };
  }
}

const recordPaymentSchema = z.object({
  orderId: z.string().min(1),
  method: z.enum(["cash", "promptpay_qr", "transfer"]),
  amountSatang: z.number().int().min(1).max(100_000_000),
  reference: z.string().trim().max(80).optional().nullable(),
  idempotencyKey: z.string().trim().max(100).optional().nullable(),
});

export type RecordPosPaymentActionInput = z.infer<typeof recordPaymentSchema>;

/** Record one tender against an existing unpaid bill (partial or full). */
export async function recordPosPaymentAction(
  input: RecordPosPaymentActionInput,
): Promise<PosActionState & { fullyPaid?: boolean }> {
  const t = await getTranslations("pos");
  const parsed = recordPaymentSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_sell");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `pos_payment:${shopId}:${actor.id}`,
      limit: 300,
      windowMs: 10 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการรับชำระถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งบันทึกรับชำระเกิน 300 ครั้งใน 10 นาที",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };

    const p = parsed.data;
    const res = await new RecordOrderPaymentUseCase(
      container.orderRepository,
      container.orderPaymentRepository,
      container.posShiftRepository,
      earnPointsUseCase(),
    ).execute({
      shopId,
      orderId: p.orderId,
      method: p.method,
      amountSatang: p.amountSatang,
      reference: p.reference ?? null,
      performedBy: actor.id,
      idempotencyKey: p.idempotencyKey ?? null,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.posPaymentRecorded,
      targetType: "order",
      targetId: p.orderId,
      shopId,
      ip,
      metadata: {
        method: p.method,
        amountSatang: p.amountSatang,
        fullyPaid: res.fullyPaid,
      },
    });
    revalidatePos(p.orderId);
    return { ok: true, fullyPaid: res.fullyPaid };
  } catch (e) {
    return { error: await posErrorMessage(e) };
  }
}

const splitPaymentSchema = z.object({
  orderId: z.string().min(1),
  payments: z.array(tenderSchema).min(1).max(6),
  idempotencyKeyPrefix: z.string().trim().max(80).optional().nullable(),
});

export type SplitPosPaymentActionInput = z.infer<typeof splitPaymentSchema>;

/** Pay an existing bill with several tenders (cash + QR + transfer). */
export async function splitPosPaymentAction(
  input: SplitPosPaymentActionInput,
): Promise<PosActionState & { fullyPaid?: boolean }> {
  const t = await getTranslations("pos");
  const parsed = splitPaymentSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_sell");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `pos_payment:${shopId}:${actor.id}`,
      limit: 300,
      windowMs: 10 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการรับชำระถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งบันทึกรับชำระเกิน 300 ครั้งใน 10 นาที",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };

    const p = parsed.data;
    const res = await new SplitPaymentUseCase(
      container.orderRepository,
      container.orderPaymentRepository,
      container.posShiftRepository,
      earnPointsUseCase(),
    ).execute({
      shopId,
      orderId: p.orderId,
      payments: p.payments.map((x) => ({
        method: x.method as "cash" | "promptpay_qr" | "transfer",
        amountSatang: x.amountSatang,
        reference: x.reference ?? null,
      })),
      performedBy: actor.id,
      idempotencyKeyPrefix: p.idempotencyKeyPrefix ?? null,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.posPaymentRecorded,
      targetType: "order",
      targetId: p.orderId,
      shopId,
      ip,
      metadata: {
        split: true,
        payments: res.payments.map((x) => ({
          method: x.method,
          amountSatang: x.amountSatang,
        })),
        fullyPaid: res.fullyPaid,
      },
    });
    revalidatePos(p.orderId);
    return { ok: true, fullyPaid: res.fullyPaid };
  } catch (e) {
    return { error: await posErrorMessage(e) };
  }
}

const refundSchema = z.object({
  orderId: z.string().min(1),
  amountSatang: z.number().int().min(1).max(100_000_000),
  reason: z.string().trim().min(2).max(300),
  method: z.enum(["cash", "promptpay_qr", "tab", "transfer"]).optional(),
});

export type RefundOrderActionInput = z.infer<typeof refundSchema>;

/** Append a refund (full or partial) for a paid bill. */
export async function refundOrderAction(
  input: RefundOrderActionInput,
): Promise<PosActionState & { refundedTotalSatang?: number }> {
  const t = await getTranslations("pos");
  const parsed = refundSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_refund");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `pos_refund:${shopId}:${actor.id}`,
      limit: 60,
      windowMs: 60 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการคืนเงินถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งคืนเงินเกิน 60 ครั้งใน 1 ชั่วโมง",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };

    const p = parsed.data;
    const res = await new RefundOrderUseCase(
      container.orderRepository,
      container.orderPaymentRepository,
      container.posShiftRepository,
    ).execute({
      shopId,
      orderId: p.orderId,
      amountSatang: p.amountSatang,
      reason: p.reason,
      method: p.method,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.posRefunded,
      targetType: "order",
      targetId: p.orderId,
      shopId,
      ip,
      metadata: {
        amountSatang: p.amountSatang,
        reason: p.reason,
        method: res.refund.method,
        refundedTotalSatang: res.refundedTotalSatang,
      },
    });
    revalidatePos(p.orderId);
    return { ok: true, refundedTotalSatang: res.refundedTotalSatang };
  } catch (e) {
    return { error: await posErrorMessage(e) };
  }
}
