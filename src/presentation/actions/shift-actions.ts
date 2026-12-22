"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireShopPermission } from "@/src/infrastructure/auth/session";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { OpenShiftUseCase } from "@/src/application/use-cases/shift/OpenShiftUseCase";
import { CloseShiftUseCase } from "@/src/application/use-cases/shift/CloseShiftUseCase";
import {
  ShiftServiceError,
  type ShiftErrorCode,
} from "@/src/application/use-cases/shift/shift-errors";

export interface ShiftActionState {
  ok?: true;
  error?: string;
  varianceSatang?: number;
  expectedCashSatang?: number;
}

async function shiftErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("shift");
  if (e instanceof ShiftServiceError) {
    return t(`errors.${e.code as ShiftErrorCode}`);
  }
  return e instanceof Error ? e.message : t("errors.invalid_input");
}

function revalidateShift() {
  revalidatePath("/shop/shifts");
  revalidatePath("/shop/pos");
  revalidatePath("/shop/reports/daily");
}

const openShiftSchema = z.object({
  openingFloatSatang: z.number().int().min(0).max(100_000_000),
  note: z.string().trim().max(200).optional().nullable(),
});

export type OpenShiftActionInput = z.infer<typeof openShiftSchema>;

/** Open a cashier shift with the opening drawer float. */
export async function openShiftAction(
  input: OpenShiftActionInput,
): Promise<ShiftActionState> {
  const t = await getTranslations("shift");
  const parsed = openShiftSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_shift");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `shift_open:${shopId}:${actor.id}`,
      limit: 30,
      windowMs: 60 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ เปิดกะถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งเปิดกะเกิน 30 ครั้งใน 1 ชั่วโมง",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };
    const shift = await new OpenShiftUseCase(
      container.posShiftRepository,
    ).execute({
      shopId,
      openingFloatSatang: parsed.data.openingFloatSatang,
      openedBy: actor.id,
      note: parsed.data.note ?? null,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.shiftOpened,
      targetType: "pos_shift",
      targetId: shift.id,
      shopId,
      ip,
      metadata: { openingFloatSatang: shift.openingFloatSatang },
    });
    revalidateShift();
    return { ok: true };
  } catch (e) {
    return { error: await shiftErrorMessage(e) };
  }
}

const closeShiftSchema = z.object({
  countedCashSatang: z.number().int().min(0).max(100_000_000),
  note: z.string().trim().max(200).optional().nullable(),
});

export type CloseShiftActionInput = z.infer<typeof closeShiftSchema>;

/** Close the open shift: reconcile expected vs counted cash + variance. */
export async function closeShiftAction(
  input: CloseShiftActionInput,
): Promise<ShiftActionState> {
  const t = await getTranslations("shift");
  const parsed = closeShiftSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("pos_shift");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `shift_close:${shopId}:${actor.id}`,
      limit: 30,
      windowMs: 60 * 60_000,
      shopId,
      actorUserId: actor.id,
      ip,
      alertTitle: "⚠️ ปิดกะถี่ผิดปกติ",
      alertBody: "บัญชีหนึ่งปิดกะเกิน 30 ครั้งใน 1 ชั่วโมง",
    });
    if (!guard.allowed) return { error: t("errors.rate_limited") };
    const res = await new CloseShiftUseCase(
      container.posShiftRepository,
      container.orderRepository,
      container.orderPaymentRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      countedCashSatang: parsed.data.countedCashSatang,
      closedBy: actor.id,
      note: parsed.data.note ?? null,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.shiftClosed,
      targetType: "pos_shift",
      targetId: res.shift.id,
      shopId,
      ip,
      metadata: {
        openingFloatSatang: res.shift.openingFloatSatang,
        cashInSatang: res.cashInSatang,
        cashRefundSatang: res.cashRefundSatang,
        expectedCashSatang: res.expectedCashSatang,
        countedCashSatang: res.countedCashSatang,
        varianceSatang: res.varianceSatang,
      },
    });
    revalidateShift();
    return {
      ok: true,
      varianceSatang: res.varianceSatang,
      expectedCashSatang: res.expectedCashSatang,
    };
  } catch (e) {
    return { error: await shiftErrorMessage(e) };
  }
}
