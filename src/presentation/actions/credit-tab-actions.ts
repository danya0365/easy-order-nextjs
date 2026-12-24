"use server";

import { revalidatePath } from "next/cache";

import { container } from "@/src/infrastructure/di/container";
import {
  requireShopPermission,
  requireShopWrite,
} from "@/src/infrastructure/auth/session";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bahtToSatang } from "@/src/presentation/lib/money";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import {
  OpenCreditAccountUseCase,
  RemoveCreditIdCardUseCase,
  SetCreditAccountStatusUseCase,
  UpdateCreditAccountUseCase,
  UploadCreditIdCardUseCase,
  type CreditIdCardUpload,
} from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import {
  SettleTabPaymentUseCase,
  VoidTabPaymentUseCase,
  WriteOffTabBillUseCase,
} from "@/src/application/use-cases/credit-tab/SettleTabPaymentUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";

export interface CreditActionResult {
  error?: string;
  ok?: true;
}

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

function parseBaht(raw: string, label: string): number {
  const baht = Number(raw);
  if (!Number.isFinite(baht) || baht < 0) throw new Error(`${label}ไม่ถูกต้อง`);
  return bahtToSatang(baht);
}

async function readIdCardUpload(formData: FormData): Promise<CreditIdCardUpload> {
  const photo = formData.get("idCardPhoto");
  if (!photo || typeof photo === "string") {
    throw new Error("กรุณาแนบรูปถ่ายบัตรประชาชนลูกหนี้");
  }
  const file = photo as File;
  if (!file.size) throw new Error("กรุณาแนบรูปถ่ายบัตรประชาชนลูกหนี้");
  return {
    contentType: file.type,
    bytes: new Uint8Array(await file.arrayBuffer()),
  };
}

function revalidateTabs(customerId?: string) {
  revalidatePath("/shop/tabs");
  if (customerId) revalidatePath(`/shop/tabs/${customerId}`);
  revalidatePath("/shop/customers");
  revalidatePath("/staff/orders");
  revalidatePath("/staff/customers");
  if (customerId) revalidatePath(`/staff/customers/${customerId}`);
}

/** Owner opens a credit line for a customer. */
export async function openCreditAccountAction(
  formData: FormData,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const customerId = str(formData.get("customerId"));
    if (!customerId) return { error: "ไม่พบลูกค้า" };
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `tab_open:${shopId}:${ip}`,
      limit: 20,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ เปิดบัญชีเงินเชื่อถี่ผิดปกติ",
      alertBody: "มีการเปิดบัญชีเงินเชื่อหลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) return { error: "ทำรายการถี่เกินไป กรุณารอสักครู่" };

    const dueDays = Number(str(formData.get("dueDays")) || "7");
    const idCard = await readIdCardUpload(formData);
    await new OpenCreditAccountUseCase(
      container.customerRepository,
      container.customerCreditRepository,
      container.slipStorage,
    ).execute({
      shopId,
      customerId,
      creditLimitSatang: parseBaht(str(formData.get("limitBaht")), "วงเงิน"),
      dueDays,
      autoIncreaseEnabled: str(formData.get("autoIncreaseEnabled")) === "1",
      note: str(formData.get("note")) || null,
      openedBy: actor.id,
      idCard,
      idCardConsent: str(formData.get("idCardConsent")) === "1",
    });

    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditAccountOpened,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip,
    });
    revalidateTabs(customerId);
    revalidatePath(`/shop/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Owner uploads or replaces the debtor's ID-card photo (PDPA-restricted). */
export async function uploadCreditIdCardAction(
  formData: FormData,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const customerId = str(formData.get("customerId"));
    if (!customerId) return { error: "ไม่พบลูกค้า" };
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `tab_idcard:${shopId}:${ip}`,
      limit: 30,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ อัปโหลดบัตรประชาชนถี่ผิดปกติ",
      alertBody: "มีการอัปโหลดรูปบัตรประชาชนหลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) return { error: "ทำรายการถี่เกินไป กรุณารอสักครู่" };

    const result = await new UploadCreditIdCardUseCase(
      container.customerCreditRepository,
      container.slipStorage,
    ).execute({
      shopId,
      customerId,
      idCard: await readIdCardUpload(formData),
      idCardConsent: str(formData.get("idCardConsent")) === "1",
      uploadedBy: actor.id,
    });

    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditIdCardUploaded,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip,
      metadata: {
        replaced: result.replaced,
        consentVersion: result.account.idCardConsentVersion,
      },
    });
    revalidateTabs(customerId);
    revalidatePath(`/shop/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Owner removes the debtor's ID-card photo + consent record. */
export async function removeCreditIdCardAction(
  customerId: string,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `tab_idcard_remove:${shopId}:${ip}`,
      limit: 30,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ ลบรูปบัตรประชาชนถี่ผิดปกติ",
      alertBody: "มีการลบรูปบัตรประชาชนหลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) return { error: "ทำรายการถี่เกินไป กรุณารอสักครู่" };
    const result = await new RemoveCreditIdCardUseCase(
      container.customerCreditRepository,
      container.slipStorage,
    ).execute(shopId, customerId);
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditIdCardRemoved,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip,
      metadata: { removed: result.removed },
    });
    revalidateTabs(customerId);
    revalidatePath(`/shop/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Owner edits the cap / due window. */
export async function updateCreditAccountAction(
  formData: FormData,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const customerId = str(formData.get("customerId"));
    if (!customerId) return { error: "ไม่พบลูกค้า" };
    await new UpdateCreditAccountUseCase(
      container.customerCreditRepository,
    ).execute(shopId, customerId, {
      creditLimitSatang: parseBaht(str(formData.get("limitBaht")), "วงเงิน"),
      dueDays: Number(str(formData.get("dueDays")) || "7"),
      ...(formData.has("autoIncreaseEnabled")
        ? { autoIncreaseEnabled: str(formData.get("autoIncreaseEnabled")) === "1" }
        : {}),
      ...(formData.has("note") ? { note: str(formData.get("note")) || null } : {}),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditAccountUpdated,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip: await getClientIp(),
    });
    revalidateTabs(customerId);
    revalidatePath(`/shop/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Suspend or resume the credit line (overdue bills stay payable). */
export async function setCreditAccountStatusAction(
  customerId: string,
  action: "suspend" | "resume",
  reason?: string,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const uc = new SetCreditAccountStatusUseCase(
      container.customerCreditRepository,
    );
    if (action === "suspend") {
      await uc.suspend(shopId, customerId, reason?.trim() || "ระงับโดยร้าน");
    } else {
      await uc.resume(shopId, customerId);
    }
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action:
        action === "suspend"
          ? AUDIT_ACTIONS.creditAccountSuspended
          : AUDIT_ACTIONS.creditAccountResumed,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip: await getClientIp(),
      metadata: action === "suspend" ? { reason: reason ?? null } : null,
    });
    revalidateTabs(customerId);
    revalidatePath(`/shop/customers/${customerId}`);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Record money received (full or partial, FIFO across bills). */
export async function settleTabPaymentAction(
  formData: FormData,
): Promise<CreditActionResult & { receiptNo?: string }> {
  try {
    // Owner/admin, or a branch_staff granted `credit_collect` (counter staff
    // may receive credit payments, but still cannot manage the credit account).
    const { actor, shopId } = await requireShopPermission("credit_collect");
    const customerId = str(formData.get("customerId"));
    if (!customerId) return { error: "ไม่พบลูกค้า" };
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `tab_settle:${shopId}:${actor.id}`,
      limit: 40,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ รับเงินบัญชีเงินเชื่อถี่ผิดปกติ",
      alertBody: "มีการบันทึกรับเงินหลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) return { error: "ทำรายการถี่เกินไป กรุณารอสักครู่" };

    const methodRaw = str(formData.get("method"));
    const method =
      methodRaw === "promptpay_qr" || methodRaw === "transfer"
        ? methodRaw
        : "cash";

    const result = await new SettleTabPaymentUseCase(
      container.orderRepository,
      container.customerCreditRepository,
      new EarnPointsFromOrderUseCase(
        container.shopRepository,
        container.loyaltyPointsSettingsRepository,
        container.loyaltyPointsBalanceRepository,
        container.loyaltyPointsTransactionRepository,
      ),
    ).execute({
      shopId,
      customerId,
      amountSatang: parseBaht(str(formData.get("amountBaht")), "จำนวนเงิน"),
      method,
      note: str(formData.get("note")) || null,
      performedBy: actor.id,
    });

    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditPaymentReceived,
      targetType: "customer",
      targetId: customerId,
      shopId,
      ip,
      metadata: {
        amountSatang: result.payment.amountSatang,
        method,
        receiptNo: result.payment.receiptNo,
        closedOrders: result.closedOrderIds.length,
        autoIncreased: result.autoIncreased,
      },
    });
    revalidateTabs(customerId);
    revalidatePath("/shop/orders");
    return { ok: true, receiptNo: result.payment.receiptNo ?? undefined };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Undo a mistaken receipt (points already awarded are not clawed back). */
export async function voidTabPaymentAction(
  customerId: string,
  paymentId: string,
  reason?: string,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    await new VoidTabPaymentUseCase(
      container.orderRepository,
      container.customerCreditRepository,
    ).execute(shopId, paymentId, actor.id, reason?.trim() || null);
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditPaymentVoided,
      targetType: "tab_payment",
      targetId: paymentId,
      shopId,
      ip: await getClientIp(),
      metadata: { customerId, reason: reason ?? null },
    });
    revalidateTabs(customerId);
    revalidatePath("/shop/orders");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Write off what a bill still owes (bad debt). */
export async function writeOffTabBillAction(
  customerId: string,
  orderId: string,
  reason?: string,
): Promise<CreditActionResult> {
  try {
    const { actor, shopId } = await requireShopWrite();
    await new WriteOffTabBillUseCase(
      container.orderRepository,
      container.customerCreditRepository,
    ).execute({
      shopId,
      customerId,
      orderId,
      performedBy: actor.id,
      reason: reason?.trim() || null,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.creditBillWrittenOff,
      targetType: "order",
      targetId: orderId,
      shopId,
      ip: await getClientIp(),
      metadata: { customerId, reason: reason ?? null },
    });
    revalidateTabs(customerId);
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
