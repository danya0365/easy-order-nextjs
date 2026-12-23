"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import {
  requireShopPermission,
  requireShopWrite,
} from "@/src/infrastructure/auth/session";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bahtToSatang } from "@/src/presentation/lib/money";
import { bangkokLocalToIso } from "@/src/presentation/lib/bangkok-time";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { UpdateRentalModuleSettingsUseCase } from "@/src/application/use-cases/rental/UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "@/src/application/use-cases/rental/CreateRentalResourceUseCase";
import { UpdateRentalResourceUseCase } from "@/src/application/use-cases/rental/UpdateRentalResourceUseCase";
import { StartRentalSessionUseCase } from "@/src/application/use-cases/rental/StartRentalSessionUseCase";
import { ExtendRentalSessionUseCase } from "@/src/application/use-cases/rental/ExtendRentalSessionUseCase";
import { StopRentalSessionUseCase } from "@/src/application/use-cases/rental/StopRentalSessionUseCase";
import { CancelRentalSessionUseCase } from "@/src/application/use-cases/rental/CancelRentalSessionUseCase";
import { SettleRentalSessionUseCase } from "@/src/application/use-cases/rental/SettleRentalSessionUseCase";
import { CreateRentalBookingUseCase } from "@/src/application/use-cases/rental/CreateRentalBookingUseCase";
import { CheckInRentalBookingUseCase } from "@/src/application/use-cases/rental/CheckInRentalBookingUseCase";
import { CancelRentalBookingUseCase } from "@/src/application/use-cases/rental/CancelRentalBookingUseCase";
import { ConfirmRentalBookingUseCase } from "@/src/application/use-cases/rental/ConfirmRentalBookingUseCase";
import { RejectRentalBookingUseCase } from "@/src/application/use-cases/rental/RejectRentalBookingUseCase";
import { MarkRentalBookingDepositPaidUseCase } from "@/src/application/use-cases/rental/MarkRentalBookingDepositPaidUseCase";
import { RescheduleRentalBookingUseCase } from "@/src/application/use-cases/rental/RescheduleRentalBookingUseCase";
import { ResolveRentalBookingDepositUseCase } from "@/src/application/use-cases/rental/ResolveRentalBookingDepositUseCase";
import { NotifyRentalWaitlistUseCase } from "@/src/application/use-cases/rental/NotifyRentalWaitlistUseCase";
import { ConvertRentalWaitlistUseCase } from "@/src/application/use-cases/rental/ConvertRentalWaitlistUseCase";
import { CancelRentalWaitlistUseCase } from "@/src/application/use-cases/rental/CancelRentalWaitlistUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import {
  RentalServiceError,
  type RentalErrorCode,
} from "@/src/application/use-cases/rental/rental-errors";
import {
  isValidThaiPhone,
  normalizePhone,
} from "@/src/domain/services/phone";

export interface RentalActionState {
  error?: string;
  success?: string;
}

async function rentalErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("rental");
  if (e instanceof RentalServiceError) {
    if (e.code === "invalid_input" && e.message && e.message !== e.code) {
      return e.message;
    }
    return t(`errors.${e.code as RentalErrorCode}`);
  }
  return e instanceof Error ? e.message : t("errors.invalid_input");
}

async function guardRentalWrite(
  shopId: string,
  actorId: string,
): Promise<boolean> {
  const rl = await container.rateLimitRepository.hit(
    `rental_write:${shopId}:${actorId}`,
    180,
    60 * 60 * 1000,
  );
  return rl.allowed;
}

function earnPointsUseCase() {
  return new EarnPointsFromOrderUseCase(
    container.shopRepository,
    container.loyaltyPointsSettingsRepository,
    container.loyaltyPointsBalanceRepository,
    container.loyaltyPointsTransactionRepository,
  );
}

/** Shop: toggle the rental (PS5 / hourly equipment) module in settings. */
export async function updateRentalModuleAction(
  _prev: RentalActionState,
  formData: FormData,
): Promise<RentalActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      const t = await getTranslations("rental");
      return { error: t("errors.rate_limited") };
    }
    const depositRaw = String(formData.get("rentalBookingDepositBaht") ?? "").trim();
    const depositBaht = depositRaw === "" ? 0 : Number(depositRaw);
    if (!Number.isFinite(depositBaht) || depositBaht < 0 || depositBaht > 100_000) {
      const t = await getTranslations("rental");
      return { error: t("moduleDepositInvalid") };
    }
    const shop = await new UpdateRentalModuleSettingsUseCase(
      container.shopRepository,
    ).execute(shopId, {
      rentalEnabled: formData.get("rentalEnabled") === "on",
      rentalBookingRequireApproval:
        formData.get("rentalBookingRequireApproval") === "on",
      rentalBookingDepositSatang: bahtToSatang(depositBaht),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalModuleUpdated,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: {
        rentalEnabled: shop.rentalEnabled,
        rentalBookingRequireApproval: shop.rentalBookingRequireApproval,
        rentalBookingDepositSatang: shop.rentalBookingDepositSatang,
      },
    });
    revalidatePath("/shop/settings");
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/resources");
    revalidatePath("/shop/rental/settings");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const resourceInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["ps5", "other"]).optional(),
  hourlyRateBaht: z.number().finite().min(0).max(100_000),
  overtimeRateBaht: z.number().finite().min(0).max(100_000).optional().nullable(),
  billingUnitMinutes: z.number().int().min(1).max(1440).optional(),
  minimumMinutes: z.number().int().min(0).max(1440).optional(),
  graceMinutes: z.number().int().min(0).max(1440).optional(),
  sortOrder: z.number().int().min(-100000).max(100000).optional(),
});

export type RentalResourceFormInput = z.infer<typeof resourceInputSchema>;

/** Shop: create a rentable resource. */
export async function createRentalResourceAction(
  input: RentalResourceFormInput,
): Promise<RentalActionState & { resourceId?: string }> {
  const t = await getTranslations("rental");
  const parsed = resourceInputSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const resource = await new CreateRentalResourceUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      name: p.name,
      kind: p.kind ?? "ps5",
      hourlyRateSatang: bahtToSatang(p.hourlyRateBaht),
      overtimeRateSatang:
        p.overtimeRateBaht === undefined || p.overtimeRateBaht === null
          ? null
          : bahtToSatang(p.overtimeRateBaht),
      billingUnitMinutes: p.billingUnitMinutes,
      minimumMinutes: p.minimumMinutes,
      graceMinutes: p.graceMinutes,
      sortOrder: p.sortOrder,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalResourceCreated,
      targetType: "rental_resource",
      targetId: resource.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        name: resource.name,
        hourlyRateSatang: resource.hourlyRateSatang,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/resources");
    return { success: "saved", resourceId: resource.id };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: update a resource's name/rate rule/active state. */
export async function updateRentalResourceAction(
  resourceId: string,
  input: Partial<RentalResourceFormInput> & { isActive?: boolean },
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const idParsed = z.string().min(1).safeParse(resourceId);
  if (!idParsed.success) return { error: t("errors.invalid_input") };
  const parsed = resourceInputSchema
    .partial()
    .extend({ isActive: z.boolean().optional() })
    .safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const resource = await new UpdateRentalResourceUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute(shopId, idParsed.data, {
      ...(p.name !== undefined ? { name: p.name } : {}),
      ...(p.kind !== undefined ? { kind: p.kind } : {}),
      ...(p.hourlyRateBaht !== undefined
        ? { hourlyRateSatang: bahtToSatang(p.hourlyRateBaht) }
        : {}),
      ...(p.overtimeRateBaht !== undefined
        ? {
            overtimeRateSatang:
              p.overtimeRateBaht === null
                ? null
                : bahtToSatang(p.overtimeRateBaht),
          }
        : {}),
      ...(p.billingUnitMinutes !== undefined
        ? { billingUnitMinutes: p.billingUnitMinutes }
        : {}),
      ...(p.minimumMinutes !== undefined
        ? { minimumMinutes: p.minimumMinutes }
        : {}),
      ...(p.graceMinutes !== undefined ? { graceMinutes: p.graceMinutes } : {}),
      ...(p.sortOrder !== undefined ? { sortOrder: p.sortOrder } : {}),
      ...(p.isActive !== undefined ? { isActive: p.isActive } : {}),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalResourceUpdated,
      targetType: "rental_resource",
      targetId: resource.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        name: resource.name,
        hourlyRateSatang: resource.hourlyRateSatang,
        isActive: resource.isActive,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/resources");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

const startSessionSchema = z.object({
  resourceId: z.string().min(1),
  customerName: z.string().trim().max(80).optional().nullable(),
  customerPhone: z.string().trim().max(30).optional().nullable(),
  plannedEndAt: z.string().optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
});

export type StartRentalSessionActionInput = z.infer<typeof startSessionSchema>;

/** Shop: start a rental session on an available resource. */
export async function startRentalSessionAction(
  input: StartRentalSessionActionInput,
): Promise<RentalActionState & { sessionId?: string }> {
  const t = await getTranslations("rental");
  const parsed = startSessionSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;

    let customerId: string | null = null;
    let customerName = p.customerName?.trim() || null;
    let customerPhone = p.customerPhone?.trim() || null;
    if (customerPhone) {
      if (!isValidThaiPhone(customerPhone)) {
        return { error: t("errors.invalid_input") };
      }
      const normalized = normalizePhone(customerPhone);
      const customer = await container.customerRepository.findOrCreate(
        shopId,
        normalized,
        customerName,
      );
      customerId = customer.id;
      customerPhone = normalized;
      if (!customerName) customerName = customer.displayName;
    }

    const session = await new StartRentalSessionUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.customerRepository,
    ).execute({
      shopId,
      resourceId: p.resourceId,
      customerId,
      customerName,
      customerPhone,
      plannedEndAt: p.plannedEndAt || null,
      note: p.note || null,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalSessionStarted,
      targetType: "rental_session",
      targetId: session.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: session.resourceId,
        plannedEndAt: session.plannedEndAt,
        rateSnapshotSatang: session.rateSnapshotSatang,
      },
    });
    revalidatePath("/shop/rental");
    return { success: "saved", sessionId: session.id };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: extend a running session's planned end. */
export async function extendRentalSessionAction(input: {
  sessionId: string;
  plannedEndAt: string;
}): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({
      sessionId: z.string().min(1),
      plannedEndAt: z.string().min(1),
    })
    .safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const session = await new ExtendRentalSessionUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      sessionId: parsed.data.sessionId,
      plannedEndAt: parsed.data.plannedEndAt,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalSessionExtended,
      targetType: "rental_session",
      targetId: session.id,
      shopId,
      ip: await getClientIp(),
      metadata: { plannedEndAt: session.plannedEndAt },
    });
    revalidatePath("/shop/rental");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: stop a running session (server clock computes the charge). */
export async function stopRentalSessionAction(
  sessionId: string,
): Promise<RentalActionState & { chargeSatang?: number; durationMinutes?: number }> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(sessionId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const session = await new StopRentalSessionUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      sessionId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalSessionStopped,
      targetType: "rental_session",
      targetId: session.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: session.resourceId,
        durationMinutes: session.durationMinutes,
        chargeSatang: session.chargeSatang,
      },
    });
    revalidatePath("/shop/rental");
    return {
      success: "saved",
      chargeSatang: session.chargeSatang ?? 0,
      durationMinutes: session.durationMinutes ?? 0,
    };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: cancel a session before it is settled (no charge). */
export async function cancelRentalSessionAction(
  sessionId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(sessionId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const session = await new CancelRentalSessionUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      sessionId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalSessionCancelled,
      targetType: "rental_session",
      targetId: session.id,
      shopId,
      ip: await getClientIp(),
      metadata: { resourceId: session.resourceId },
    });
    revalidatePath("/shop/rental");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: collect payment for a stopped session and create its rental order. */
export async function settleRentalSessionAction(input: {
  sessionId: string;
  paymentMethod: "cash" | "promptpay_qr" | "tab";
}): Promise<RentalActionState & { orderId?: string }> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({
      sessionId: z.string().min(1),
      paymentMethod: z.enum(["promptpay_qr", "cash", "tab"]),
    })
    .safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `rental_settle:${shopId}:${ip}`,
      limit: 120,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ ยืนยันรับชำระค่าเช่าถี่ผิดปกติ",
      alertBody: "มีการยืนยันชำระค่าเช่าหลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) {
      return { error: t("errors.rate_limited") };
    }
    const result = await new SettleRentalSessionUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.orderRepository,
      container.customerCreditRepository,
      earnPointsUseCase(),
    ).execute({
      shopId,
      sessionId: parsed.data.sessionId,
      paymentMethod: parsed.data.paymentMethod,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalSessionSettled,
      targetType: "rental_session",
      targetId: result.session.id,
      shopId,
      ip,
      metadata: {
        resourceId: result.session.resourceId,
        chargeSatang: result.session.chargeSatang,
        paymentMethod: parsed.data.paymentMethod,
        orderId: result.order?.id ?? null,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/orders");
    return { success: "saved", orderId: result.order?.id };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

const bookingFormSchema = z.object({
  resourceId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(480),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().min(1).max(30),
  note: z.string().trim().max(300).optional().nullable(),
});

export type RentalBookingFormActionInput = z.infer<typeof bookingFormSchema>;

/** Shop: create an advance booking for a customer (walk-in / phone booking). */
export async function createRentalBookingAction(
  input: RentalBookingFormActionInput,
): Promise<RentalActionState & { bookingId?: string }> {
  const t = await getTranslations("rental");
  const parsed = bookingFormSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  if (!isValidThaiPhone(p.customerPhone)) {
    return { error: t("errors.invalid_input") };
  }
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const normalizedPhone = normalizePhone(p.customerPhone);
    const booking = await new CreateRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.customerRepository,
    ).execute({
      shopId,
      resourceId: p.resourceId,
      customerName: p.customerName,
      customerPhone: normalizedPhone,
      startsAt,
      durationMinutes: p.durationMinutes,
      note: p.note || null,
      createdBy: actor.id,
      linkCustomer: true,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingCreated,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        durationMinutes: booking.durationMinutes,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved", bookingId: booking.id };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: check a booked customer in and start the live rental session. */
export async function checkInRentalBookingAction(
  bookingId: string,
): Promise<RentalActionState & { sessionId?: string }> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(bookingId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    // Attendant check-in: owner/admin or branch_staff granted `rental_manage`.
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const result = await new CheckInRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      bookingId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingCheckedIn,
      targetType: "rental_booking",
      targetId: result.booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: result.booking.resourceId,
        sessionId: result.session.id,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    revalidatePath("/rental/attendant");
    return { success: "saved", sessionId: result.session.id };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Attendant/owner: mark a due booking as a no-show so the machine can be reused. */
export async function markRentalBookingNoShowAction(
  bookingId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(bookingId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopPermission("rental_manage");
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const existing = await container.rentalRepository.findBookingById(
      shopId,
      parsed.data,
    );
    if (!existing) return { error: t("errors.not_found") };
    if (Date.parse(existing.startsAt) > Date.now()) {
      return { error: t("errors.not_due") };
    }
    const booking = await new CancelRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      bookingId: parsed.data,
      status: "no_show",
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingNoShow,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        status: booking.status,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    revalidatePath("/rental/attendant");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: cancel a booking or mark it as a no-show. */
export async function cancelRentalBookingAction(
  bookingId: string,
  opts: { noShow?: boolean } = {},
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({ bookingId: z.string().min(1), noShow: z.boolean().optional() })
    .safeParse({ bookingId, noShow: opts.noShow });
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const status = parsed.data.noShow ? "no_show" : "cancelled";
    const booking = await new CancelRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      bookingId: parsed.data.bookingId,
      status,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: parsed.data.noShow
        ? AUDIT_ACTIONS.rentalBookingNoShow
        : AUDIT_ACTIONS.rentalBookingCancelled,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        status: booking.status,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: approve a pending public booking. */
export async function confirmRentalBookingAction(
  bookingId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(bookingId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const booking = await new ConfirmRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      bookingId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingConfirmed,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: { status: booking.status },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: reject a pending public booking. */
export async function rejectRentalBookingAction(
  bookingId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(bookingId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const booking = await new RejectRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      bookingId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingRejected,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: { status: booking.status },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: confirm receipt of a pending booking's deposit (QR / cash). */
export async function markRentalBookingDepositPaidAction(
  bookingId: string,
  opts: { method?: "promptpay_qr" | "cash" } = {},
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({
      bookingId: z.string().min(1),
      method: z.enum(["promptpay_qr", "cash"]).optional(),
    })
    .safeParse({ bookingId, method: opts.method });
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const booking = await new MarkRentalBookingDepositPaidUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      bookingId: parsed.data.bookingId,
      method: parsed.data.method ?? "promptpay_qr",
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingDepositPaid,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        method: booking.depositPaymentMethod,
        depositSatang: booking.depositSatang,
        status: booking.status,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: mark a waitlist entry as notified (customer contacted). */
export async function notifyRentalWaitlistAction(
  waitlistId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(waitlistId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const entry = await new NotifyRentalWaitlistUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({ shopId, waitlistId: parsed.data });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalWaitlistNotified,
      targetType: "rental_waitlist",
      targetId: entry.id,
      shopId,
      ip: await getClientIp(),
      metadata: { status: entry.status },
    });
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: convert a waitlist entry into a confirmed booking. */
export async function convertRentalWaitlistAction(
  waitlistId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(waitlistId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const result = await new ConvertRentalWaitlistUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.customerRepository,
    ).execute({
      shopId,
      waitlistId: parsed.data,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalWaitlistConverted,
      targetType: "rental_waitlist",
      targetId: result.waitlist.id,
      shopId,
      ip: await getClientIp(),
      metadata: { bookingId: result.booking.id },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: cancel a waitlist entry. */
export async function cancelRentalWaitlistAction(
  waitlistId: string,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z.string().min(1).safeParse(waitlistId);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const entry = await new CancelRentalWaitlistUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({ shopId, waitlistId: parsed.data });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalWaitlistCancelled,
      targetType: "rental_waitlist",
      targetId: entry.id,
      shopId,
      ip: await getClientIp(),
      metadata: { status: entry.status },
    });
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

const rescheduleBookingSchema = z.object({
  bookingId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(480),
});

export type RescheduleRentalBookingFormInput = z.infer<
  typeof rescheduleBookingSchema
>;

/** Shop: move a pending/booked reservation to a new date/time. */
export async function rescheduleRentalBookingAction(
  input: RescheduleRentalBookingFormInput,
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = rescheduleBookingSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const booking = await new RescheduleRentalBookingUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      shopId,
      bookingId: p.bookingId,
      startsAt,
      durationMinutes: p.durationMinutes,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingRescheduled,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        rescheduleCount: booking.rescheduleCount,
      },
    });
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}

/** Shop: record/override the refund-or-forfeit outcome of a paid deposit. */
export async function resolveRentalBookingDepositAction(
  bookingId: string,
  resolution: "refunded" | "forfeited",
): Promise<RentalActionState> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({
      bookingId: z.string().min(1),
      resolution: z.enum(["refunded", "forfeited"]),
    })
    .safeParse({ bookingId, resolution });
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardRentalWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const booking = await new ResolveRentalBookingDepositUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({
      shopId,
      bookingId: parsed.data.bookingId,
      resolution: parsed.data.resolution,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.rentalBookingDepositResolved,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        resolution: booking.depositResolution,
        depositSatang: booking.depositSatang,
        status: booking.status,
      },
    });
    revalidatePath("/shop/rental/bookings");
    return { success: "saved" };
  } catch (e) {
    return { error: await rentalErrorMessage(e) };
  }
}
