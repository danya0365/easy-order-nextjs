"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import {
  requireShopWrite,
  requireShopPermission,
  operatorContext,
} from "@/src/infrastructure/auth/session";
import { requireKioskShop } from "@/src/infrastructure/auth/kiosk";
import { assertShopActive } from "@/src/infrastructure/auth/billing-guard";
import { requireOrderAccess } from "@/src/infrastructure/auth/order-access";
import { getMemberToken, setMemberCookie } from "@/src/infrastructure/auth/member";
import { LinkOrderCustomerDeviceUseCase } from "@/src/application/use-cases/member/LinkOrderCustomerDeviceUseCase";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";
import { AdvanceOrderStatusUseCase } from "@/src/application/use-cases/order/AdvanceOrderStatusUseCase";
import { ConfirmOrderPaymentUseCase } from "@/src/application/use-cases/order/ConfirmOrderPaymentUseCase";
import { SelfServeCompleteOrderUseCase } from "@/src/application/use-cases/order/SelfServeCompleteOrderUseCase";
import { CheckLowStockNotificationsUseCase } from "@/src/application/use-cases/retail/CheckLowStockNotificationsUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { GenerateBindCodeUseCase } from "@/src/application/use-cases/member/GenerateBindCodeUseCase";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { getBaseUrl } from "@/src/presentation/lib/base-url";
import { renderPromptPayQR } from "@/src/infrastructure/services/promptpay";
import { renderQrDataUrl } from "@/src/infrastructure/services/qr";
import { withCustomerNotes, type QueueOrder } from "@/src/presentation/lib/order-notes";
import type {
  OrderStatus,
  OrderPaymentMethod,
  FulfillmentType,
} from "@/src/domain/entities";
import type { Page } from "@/src/application/repositories/pagination";
import type { OrderWithItems } from "@/src/domain/entities";

// Anti-abuse: a single kiosk device shouldn't fire more than this many orders in
// the window (real counters peak well below it); breaching alerts admins + owner.
const ORDER_RATE_LIMIT = 30;
const ORDER_RATE_WINDOW_MS = 5 * 60_000;
// Counter staff/owner placing orders: generous hourly cap per operator.
const STAFF_ORDER_RATE_LIMIT = 200;
const STAFF_ORDER_RATE_WINDOW_MS = 60 * 60_000;
// Public web (online) orders: a visitor shouldn't fire dozens of orders in a window.
const ONLINE_ORDER_RATE_LIMIT = 20;
const ONLINE_ORDER_RATE_WINDOW_MS = 5 * 60_000;
// Self-service "I paid" confirmations from a kiosk device — bounded per device+IP.
const SELF_PAY_RATE_LIMIT = 60;
const SELF_PAY_RATE_WINDOW_MS = 5 * 60_000;
// Counter staff/owner moving orders along the queue or confirming payment —
// generous hourly-ish cap per operator (same scale as POS payments).
const ORDER_STATUS_RATE_LIMIT = 300;
const ORDER_STATUS_RATE_WINDOW_MS = 10 * 60_000;
const ORDER_PAYMENT_RATE_LIMIT = 300;
const ORDER_PAYMENT_RATE_WINDOW_MS = 10 * 60_000;

export interface PlaceOrderResult {
  ok?: true;
  error?: string;
  orderId?: string;
  orderNo?: number;
  totalSatang?: number;
  paymentMethod?: OrderPaymentMethod;
  /** PromptPay QR PNG data URL when paymentMethod === "promptpay_qr". */
  qrDataUrl?: string;
  /** Credit ("tab") orders: ISO instant the bill is due. */
  tabDueAt?: string;
  /** Credit ("tab") orders: prepaid deposit collected at the counter. */
  depositSatang?: number;
  /** Bind QR — present when the customer gave a phone; scan to view order history. */
  bindQrDataUrl?: string;
}

/** Untrusted client cart → plain shape (ids as strings, bounded option lists). */
function sanitizeCart(cart: PlaceOrderActionInput["cart"]) {
  return (Array.isArray(cart) ? cart : []).map((l) => ({
    menuItemId: l?.productId ? undefined : String(l?.menuItemId ?? ""),
    productId: l?.productId ? String(l.productId) : undefined,
    quantity: Number(l?.quantity),
    optionChoiceIds: Array.isArray(l?.optionChoiceIds)
      ? l.optionChoiceIds.slice(0, 50).map((x) => String(x))
      : [],
  }));
}

export interface PlaceOrderActionInput {
  cart: {
    menuItemId?: string;
    productId?: string;
    quantity: number;
    optionChoiceIds?: string[];
  }[];
  paymentMethod: OrderPaymentMethod;
  note?: string | null;
  /** Optional walk-in identity entered at checkout. */
  customerName?: string | null;
  customerPhone?: string | null;
  /** Counter-only: prepaid deposit (satang) for a credit ("tab") order. */
  depositSatang?: number;
}

/**
 * Place an order from the kiosk. The shop is derived from the SERVER-validated
 * kiosk session (requireKioskShop) — NOT from any client input — so an order
 * can only be created on a device the shop activated. Rate-limited per device+IP.
 */
export async function placeOrderAction(
  input: PlaceOrderActionInput,
): Promise<PlaceOrderResult> {
  try {
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);

    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `order_place:${shopId}:${ip}`,
      limit: ORDER_RATE_LIMIT,
      windowMs: ORDER_RATE_WINDOW_MS,
      shopId,
      ip,
      alertTitle: "⚠️ มีการสั่งออเดอร์ถี่ผิดปกติ",
      alertBody: `อุปกรณ์หนึ่งสั่งออเดอร์เกิน ${ORDER_RATE_LIMIT} ครั้งใน 5 นาที`,
    });
    if (!guard.allowed) {
      return { error: "สั่งออเดอร์ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" };
    }

    if (input.paymentMethod === "promptpay_qr") {
      const shop = await container.shopRepository.findById(shopId);
      if (!shop?.promptpayTarget) {
        return { error: "ร้านยังไม่ได้ตั้งค่า PromptPay กรุณาเลือกจ่ายเงินสด" };
      }
    }

    // Prepaid credit (block mode only): no new customer orders once the wallet is empty.
    try {
      await container.creditService.assertCanTakeOrder(shopId);
    } catch (e) {
      return { error: (e as Error).message };
    }

    // "ลงบัญชี" is only for a device that already belongs to a member of THIS
    // shop (bind-code cookie). The identity then comes from the cookie, never
    // from the typed phone — otherwise anyone could bill someone else's tab.
    let identity = {
      name: input.customerName ?? null,
      phone: input.customerPhone ?? null,
    };
    if (input.paymentMethod === "tab") {
      const shop = await container.shopRepository.findById(shopId);
      const token = shop ? await getMemberToken(shop.slug) : null;
      const bound = token
        ? await container.customerDeviceRepository.findByToken(token)
        : null;
      if (!shop || !bound || bound.customer.shopId !== shopId) {
        return {
          error:
            "ลงบัญชีได้เฉพาะเครื่องที่ผูกบัญชีสมาชิกของร้านนี้แล้ว — สแกน QR สมาชิกก่อน แล้วลองใหม่",
        };
      }
      identity = {
        name: bound.customer.displayName ?? identity.name,
        phone: bound.customer.phone,
      };
    }

    const order = await new PlaceOrderUseCase(
      container.orderRepository,
      container.menuItemRepository,
      container.customerRepository,
      container.shopRepository,
      container.menuOptionRepository,
      container.platformSettingsRepository,
      container.customerCreditRepository,
      container.productRepository,
    ).execute({
      shopId,
      paymentMethod: input.paymentMethod,
      note: input.note ?? null,
      customerName: identity.name,
      customerPhone: identity.phone,
      channel: "kiosk",
      cart: sanitizeCart(input.cart),
    });

    // Retail kiosk sales deduct stock atomically in the order transaction;
    // alert the owner when a tracked product crossed its low-stock threshold.
    if (input.cart.some((l) => !!l?.productId)) {
      try {
        await new CheckLowStockNotificationsUseCase({
          products: container.productRepository,
          rateLimit: container.rateLimitRepository,
          notificationService: container.notificationService,
        }).execute(shopId);
      } catch {
        /* notification is best-effort — never fail a placed order */
      }
    }

    // Tell the shop a new order arrived (in-app + LINE/email if configured).
    await container.notificationService.notifyShopOwner(shopId, {
      type: "new_order",
      title: `ออเดอร์ใหม่ #${order.orderNo}`,
      body: `มีออเดอร์ใหม่ ${order.items.length} รายการ รวม ${(order.totalSatang / 100).toFixed(2)} บาท`,
      linkUrl: "/shop/orders",
    });

    return await buildOrderResult(shopId, order, input.customerPhone ?? null);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Shared finalizer for a freshly placed order: render the PromptPay payment QR
 * (if applicable) and, when the customer gave a phone, a one-time history bind
 * QR they scan to view their orders. Bind-QR failures are non-fatal (the order
 * is already placed).
 */
async function buildOrderResult(
  shopId: string,
  order: OrderWithItems,
  customerPhone: string | null,
): Promise<PlaceOrderResult> {
  let qrDataUrl: string | undefined;
  if (order.paymentMethod === "promptpay_qr") {
    const shop = await container.shopRepository.findById(shopId);
    if (shop?.promptpayTarget) {
      qrDataUrl = await renderPromptPayQR(shop.promptpayTarget, order.totalSatang);
    }
  }

  let bindQrDataUrl: string | undefined;
  if (order.customerId && customerPhone?.trim()) {
    try {
      const shop = await container.shopRepository.findById(shopId);
      if (shop) {
        const { code } = await new GenerateBindCodeUseCase(
          container.customerRepository,
          container.bindCodeRepository,
        ).execute(shopId, customerPhone);
        const url = `${await getBaseUrl()}/s/${shop.slug}/link?code=${code}`;
        bindQrDataUrl = await renderQrDataUrl(url);
      }
    } catch {
      /* ignore — history binding is optional */
    }
  }

  return {
    ok: true,
    orderId: order.id,
    orderNo: order.orderNo,
    totalSatang: order.totalSatang,
    paymentMethod: order.paymentMethod,
    qrDataUrl,
    tabDueAt: order.dueAt ?? undefined,
    depositSatang: order.depositSatang > 0 ? order.depositSatang : undefined,
    bindQrDataUrl,
  };
}

export interface PlaceOnlineOrderActionInput extends PlaceOrderActionInput {
  slug: string;
  /** pickup or delivery (dine_in is kiosk-only and rejected by the use case). */
  fulfillmentType: FulfillmentType;
  deliveryAddress?: string | null;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  deliveryLandmark?: string | null;
  /** Order-sheet consent to link + remember this device ("confirm" mode). */
  linkConsent?: boolean;
}

export interface PlaceOnlineOrderResult extends PlaceOrderResult {
  /** Shop slug + fulfillment echo for the success screen. */
  shopSlug?: string;
  fulfillmentType?: FulfillmentType;
  /** True when this device is now remembered for the order's customer. */
  linked?: boolean;
}

/**
 * Place an order from the PUBLIC web page (/s/[slug]/order). Price tampering is
 * neutralized the same way as kiosk: names/fees come from the DB via the use
 * case. Rate-limited per shop+IP (public surface, unauthenticated).
 */
export async function placeOnlineOrderAction(
  input: PlaceOnlineOrderActionInput,
): Promise<PlaceOnlineOrderResult> {
  try {
    const shop = await container.shopRepository.findBySlug(input.slug);
    if (!shop) return { error: "ไม่พบร้านค้า" };
    await assertShopActive(shop.id);

    // Shop QR gate (server-side, mirrors the page UI): no valid order-access
    // cookie for THIS shop → reject, even if the UI was bypassed.
    await requireOrderAccess(input.slug, shop.id);

    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `order_online:${shop.id}:${ip}`,
      limit: ONLINE_ORDER_RATE_LIMIT,
      windowMs: ONLINE_ORDER_RATE_WINDOW_MS,
      shopId: shop.id,
      ip,
      alertTitle: "⚠️ มีการสั่งออนไลน์ถี่ผิดปกติ",
      alertBody: `ไอพีหนึ่งสั่งออนไลน์เกิน ${ONLINE_ORDER_RATE_LIMIT} ครั้งใน 5 นาที`,
    });
    if (!guard.allowed) {
      return { error: "สั่งออเดอร์ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" };
    }

    if (input.paymentMethod === "promptpay_qr" && !shop.promptpayTarget) {
      return { error: "ร้านยังไม่ได้ตั้งค่า PromptPay กรุณาเลือกจ่ายเงินสด" };
    }

    // Prepaid credit (block mode only): no new customer orders once the wallet is empty.
    try {
      await container.creditService.assertCanTakeOrder(shop.id);
    } catch (e) {
      return { error: (e as Error).message };
    }

    const order = await new PlaceOrderUseCase(
      container.orderRepository,
      container.menuItemRepository,
      container.customerRepository,
      container.shopRepository,
      container.menuOptionRepository,
      container.platformSettingsRepository,
    ).execute({
      shopId: shop.id,
      paymentMethod: input.paymentMethod,
      note: input.note ?? null,
      customerName: input.customerName ?? null,
      customerPhone: input.customerPhone ?? null,
      channel: "online",
      performedBy: null,
      fulfillmentType: input.fulfillmentType,
      deliveryAddress: input.deliveryAddress ?? null,
      deliveryLat: typeof input.deliveryLat === "number" ? input.deliveryLat : null,
      deliveryLng: typeof input.deliveryLng === "number" ? input.deliveryLng : null,
      deliveryLandmark: input.deliveryLandmark ?? null,
      cart: sanitizeCart(input.cart),
    });

    await container.notificationService.notifyShopOwner(shop.id, {
      type: "new_order",
      title: `ออเดอร์ออนไลน์ใหม่ #${order.orderNo}`,
      body: `มีออเดอร์ใหม่ ${order.items.length} รายการ รวม ${(order.totalSatang / 100).toFixed(2)} บาท`,
      linkUrl: "/shop/orders",
    });

    // Customer account linking (shop setting): remember this device for the
    // customer the order was attached to. Fail-soft — never fails the order.
    let linked = false;
    try {
      const link = await new LinkOrderCustomerDeviceUseCase(
        container.customerDeviceRepository,
      ).execute({
        shopId: shop.id,
        mode: shop.customerLinkMode,
        customerId: order.customerId ?? null,
        consent: input.linkConsent === true,
        currentToken: await getMemberToken(shop.slug),
      });
      if (link) await setMemberCookie(shop.slug, link.token);
      linked =
        !!order.customerId &&
        shop.customerLinkMode !== "off" &&
        (shop.customerLinkMode !== "confirm" || input.linkConsent === true);
    } catch {
      /* ignore — linking is a convenience */
    }

    const res = await buildOrderResult(shop.id, order, input.customerPhone ?? null);
    return {
      ...res,
      // Already remembered → the "scan to view history" QR is redundant.
      bindQrDataUrl: linked ? undefined : res.bindQrDataUrl,
      shopSlug: shop.slug,
      fulfillmentType: input.fulfillmentType,
      linked,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Self-service settlement from the KIOSK: the customer self-paid and tapped
 * "ชำระเงินแล้ว". Marks the order paid + completed in one step. The shop is
 * derived from the server-validated kiosk session (never client input), and
 * this is allowed ONLY when the shop is in self-service mode — so a staffed
 * shop's orders can never be self-marked-paid from the device. Rate-limited.
 */
export async function selfConfirmOrderAction(
  orderId: string,
): Promise<{ ok?: true; orderNo?: number; error?: string }> {
  try {
    const shopId = await requireKioskShop();
    const shop = await container.shopRepository.findById(shopId);
    if (!shop?.selfService) {
      return { error: "ร้านนี้ไม่ได้เปิดโหมดบริการตัวเอง" };
    }

    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `order_selfpay:${shopId}:${ip}`,
      limit: SELF_PAY_RATE_LIMIT,
      windowMs: SELF_PAY_RATE_WINDOW_MS,
      shopId,
      ip,
      alertTitle: "⚠️ มีการกดยืนยันจ่ายเงินถี่ผิดปกติ",
      alertBody: `อุปกรณ์หนึ่งกดยืนยันจ่ายเงินเกิน ${SELF_PAY_RATE_LIMIT} ครั้งใน 5 นาที`,
    });
    if (!guard.allowed) {
      return { error: "กดยืนยันถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" };
    }

    const order = await new SelfServeCompleteOrderUseCase(
      container.orderRepository,
      new EarnPointsFromOrderUseCase(
        container.shopRepository,
        container.loyaltyPointsSettingsRepository,
        container.loyaltyPointsBalanceRepository,
        container.loyaltyPointsTransactionRepository,
      ),
    ).execute(shopId, orderId);
    revalidatePath("/shop/orders");
    return { ok: true, orderNo: order.orderNo };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * Place an order on behalf of a customer from the authenticated counter UI
 * (owner OR branch staff). The shop comes from the logged-in operator, not a
 * kiosk device. Rate-limited per operator. Mirrors the customer identity +
 * payment handling of the kiosk flow.
 */
export async function placeOrderForCustomerAction(
  input: PlaceOrderActionInput,
): Promise<PlaceOrderResult> {
  try {
    const { actor, shopId } = await operatorContext();
    await assertShopActive(shopId);

    const guard = await container.sensitiveActionGuard.check({
      key: `order_staff:${shopId}:${actor.id}`,
      limit: STAFF_ORDER_RATE_LIMIT,
      windowMs: STAFF_ORDER_RATE_WINDOW_MS,
      shopId,
      actorUserId: actor.id,
      ip: await getClientIp(),
      alertTitle: "⚠️ มีการเปิดออเดอร์ถี่ผิดปกติ",
      alertBody: `บัญชีหนึ่งเปิดออเดอร์เกิน ${STAFF_ORDER_RATE_LIMIT} ครั้ง/ชม.`,
    });
    if (!guard.allowed) {
      return { error: "เปิดออเดอร์ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" };
    }

    if (input.paymentMethod === "promptpay_qr") {
      const shop = await container.shopRepository.findById(shopId);
      if (!shop?.promptpayTarget) {
        return { error: "ร้านยังไม่ได้ตั้งค่า PromptPay กรุณาเลือกจ่ายเงินสด" };
      }
    }

    const order = await new PlaceOrderUseCase(
      container.orderRepository,
      container.menuItemRepository,
      container.customerRepository,
      container.shopRepository,
      container.menuOptionRepository,
      container.platformSettingsRepository,
      container.customerCreditRepository,
      container.productRepository,
    ).execute({
      shopId,
      paymentMethod: input.paymentMethod,
      note: input.note ?? null,
      customerName: input.customerName ?? null,
      customerPhone: input.customerPhone ?? null,
      performedBy: actor.id,
      channel: "counter",
      depositSatang:
        typeof input.depositSatang === "number" &&
        Number.isInteger(input.depositSatang)
          ? input.depositSatang
          : undefined,
      cart: sanitizeCart(input.cart),
    });

    await new CheckLowStockNotificationsUseCase({
      products: container.productRepository,
      rateLimit: container.rateLimitRepository,
      notificationService: container.notificationService,
    }).execute(shopId);

    // Staff accountability: record who opened this counter order.
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.orderPlaced,
      targetType: "order",
      targetId: order.id,
      shopId,
      ip: await getClientIp(),
      metadata: { orderNo: order.orderNo },
    });

    revalidatePath("/shop/orders");
    revalidatePath("/staff");
    return await buildOrderResult(shopId, order, input.customerPhone ?? null);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Typeahead for the staff order-entry customer picker (shop-scoped). */
export async function searchCustomersAction(
  query: string,
): Promise<{ id: string; phone: string; displayName: string | null }[]> {
  const { shopId } = await operatorContext();
  const rows = await container.customerRepository.listByShop(shopId, query);
  return rows.map((c) => ({
    id: c.id,
    phone: c.phone,
    displayName: c.displayName,
  }));
}

/** Shop staff/owner advances an order along the queue (or cancels it). */
export async function advanceOrderStatusAction(
  orderId: string,
  to: OrderStatus,
  reason?: string,
): Promise<{ error?: string }> {
  try {
    // Owner/admin, or counter staff with `pos_sell` (KDS / queue screen).
    const { actor, shopId } = await requireShopPermission("pos_sell");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `order_status:${shopId}:${actor.id}`,
      limit: ORDER_STATUS_RATE_LIMIT,
      windowMs: ORDER_STATUS_RATE_WINDOW_MS,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการเปลี่ยนสถานะออเดอร์ถี่ผิดปกติ",
      alertBody: `บัญชีหนึ่งเปลี่ยนสถานะออเดอร์เกิน ${ORDER_STATUS_RATE_LIMIT} ครั้งใน 10 นาที`,
    });
    if (!guard.allowed) {
      const t = await getTranslations("pos");
      return { error: t("errors.rate_limited") };
    }
    const why = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
    await new AdvanceOrderStatusUseCase(
      container.orderRepository,
      container.customerCreditRepository,
    ).execute(shopId, orderId, to);
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: to === "cancelled" ? AUDIT_ACTIONS.orderCancelled : AUDIT_ACTIONS.orderStatusChanged,
      targetType: "order",
      targetId: orderId,
      shopId,
      ip,
      metadata: to === "cancelled" ? { to, reason: why || null } : { to },
    });
    revalidatePath("/shop/orders");
    revalidatePath(`/shop/orders/${orderId}`);
    revalidatePath("/staff");
    return {};
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Shop staff/owner confirms payment received (QR or cash) for an order. */
export async function confirmOrderPaymentAction(
  orderId: string,
): Promise<{ error?: string }> {
  try {
    // Owner/admin, or counter staff with `pos_sell` (KDS / queue screen).
    const { actor, shopId } = await requireShopPermission("pos_sell");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `order_payment:${shopId}:${actor.id}`,
      limit: ORDER_PAYMENT_RATE_LIMIT,
      windowMs: ORDER_PAYMENT_RATE_WINDOW_MS,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ มีการยืนยันรับเงินถี่ผิดปกติ",
      alertBody: `บัญชีหนึ่งยืนยันรับเงินเกิน ${ORDER_PAYMENT_RATE_LIMIT} ครั้งใน 10 นาที`,
    });
    if (!guard.allowed) {
      const t = await getTranslations("pos");
      return { error: t("errors.rate_limited") };
    }
    await new ConfirmOrderPaymentUseCase(
      container.orderRepository,
      new EarnPointsFromOrderUseCase(
        container.shopRepository,
        container.loyaltyPointsSettingsRepository,
        container.loyaltyPointsBalanceRepository,
        container.loyaltyPointsTransactionRepository,
      ),
    ).execute(
      shopId,
      orderId,
    );
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.orderPaymentConfirmed,
      targetType: "order",
      targetId: orderId,
      shopId,
      ip,
    });
    revalidatePath("/shop/orders");
    revalidatePath("/staff");
    return {};
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Next page of finished orders (history "load more"). */
export async function loadMoreOrderHistoryAction(
  cursor: string,
): Promise<Page<QueueOrder>> {
  const { shopId } = await requireShopWrite();
  const page = await container.orderRepository.pageHistoryByShop(shopId, { cursor });
  return { ...page, items: await withCustomerNotes(shopId, page.items) };
}
