"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireKioskShop } from "@/src/infrastructure/auth/kiosk";
import { assertShopActive } from "@/src/infrastructure/auth/billing-guard";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { isValidThaiPhone, normalizePhone } from "@/src/domain/services/phone";
import { CreateRentalBookingUseCase } from "@/src/application/use-cases/rental/CreateRentalBookingUseCase";
import { JoinRentalWaitlistUseCase } from "@/src/application/use-cases/rental/JoinRentalWaitlistUseCase";
import {
  RentalServiceError,
  type RentalErrorCode,
} from "@/src/application/use-cases/rental/rental-errors";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { renderPromptPayQR } from "@/src/infrastructure/services/promptpay";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bangkokLocalToIso } from "@/src/presentation/lib/bangkok-time";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import type { PublicRentalBookingState, PublicRentalWaitlistState } from "./public-rental-actions";

const kioskRentalSchema = z.object({
  resourceId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(480),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().min(1).max(30),
  note: z.string().trim().max(300).optional().nullable(),
});

export type KioskRentalBookingInput = z.infer<typeof kioskRentalSchema>;

async function kioskRentalErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("rental");
  if (e instanceof RentalServiceError) {
    if (e.code === "invalid_input" && e.message && e.message !== e.code) {
      return e.message;
    }
    return t(`errors.${e.code as RentalErrorCode}`);
  }
  return t("errors.invalid_input");
}

/**
 * Kiosk device: create an advance rental booking. The shop is resolved ONLY
 * from the server-validated kiosk session (never client input) and the request
 * is rate-limited per shop+IP. We intentionally do not bind the shared kiosk
 * device to the booking customer's member cookie.
 */
export async function createKioskRentalBookingAction(
  input: KioskRentalBookingInput,
): Promise<PublicRentalBookingState> {
  const t = await getTranslations("rental");
  const parsed = kioskRentalSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  if (!isValidThaiPhone(p.customerPhone)) {
    return { error: t("errors.invalid_input") };
  }
  try {
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);
    const shop = await container.shopRepository.findById(shopId);
    if (!shop) return { error: t("errors.not_found") };
    if (!isRentalEffective(shop)) return { error: t("errors.rental_disabled") };

    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `kiosk_rental_booking:${shopId}:${ip}`,
      10,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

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
      createdBy: null,
      linkCustomer: true,
      applyShopBookingPolicy: true,
    });
    const resource = await container.rentalRepository.findResourceById(
      shopId,
      booking.resourceId,
    );

    let qrDataUrl: string | undefined;
    if (
      booking.depositStatus === "unpaid" &&
      booking.depositSatang > 0 &&
      shop.promptpayTarget
    ) {
      try {
        qrDataUrl = await renderPromptPayQR(
          shop.promptpayTarget,
          booking.depositSatang,
        );
      } catch {
        /* QR rendering is best-effort; the customer can retry from bookings */
      }
    }

    const pendingHint =
      booking.status === "pending"
        ? booking.approvalRequired && booking.depositStatus === "unpaid"
          ? " · รอยืนยัน + รอมัดจำ"
          : booking.approvalRequired
            ? " · รอยืนยัน"
            : " · รอมัดจำ"
        : "";
    await container.notificationService.notifyShopOwner(shopId, {
      type: "rental_booking_created",
      title: `มีการจองใหม่ (ตู้หน้าร้าน)${booking.status === "pending" ? " (รอดำเนินการ)" : ""}: ${resource?.name ?? "เครื่องให้เช่า"}`,
      body: `${booking.customerName} โทร ${booking.customerPhone} · ${formatDateTime(booking.startsAt)}–${formatTime(booking.endsAt)} (${booking.durationMinutes} นาที)${pendingHint}`,
      linkUrl: "/shop/rental/bookings",
    });

    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalBookingCreated,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId,
      ip,
      metadata: {
        kiosk: true,
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        durationMinutes: booking.durationMinutes,
      },
    });
    revalidatePath("/shop/rental/bookings");
    return {
      success: true,
      memberLinked: false,
      booking: {
        id: booking.id,
        resourceName: resource?.name ?? "",
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        durationMinutes: booking.durationMinutes,
        status: booking.status,
        approvalRequired: booking.approvalRequired,
        depositSatang: booking.depositSatang,
        depositStatus: booking.depositStatus,
        paymentDueAt: booking.paymentDueAt,
      },
      qrDataUrl,
    };
  } catch (e) {
    return { error: await kioskRentalErrorMessage(e) };
  }
}

/**
 * Kiosk device: join the waitlist for a busy slot. Shop from kiosk session,
 * rate-limited per shop+IP, no member-cookie binding on the shared device.
 */
export async function joinKioskRentalWaitlistAction(
  input: KioskRentalBookingInput,
): Promise<PublicRentalWaitlistState> {
  const t = await getTranslations("rental");
  const parsed = kioskRentalSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  if (!isValidThaiPhone(p.customerPhone)) {
    return { error: t("errors.invalid_input") };
  }
  try {
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);
    const shop = await container.shopRepository.findById(shopId);
    if (!shop) return { error: t("errors.not_found") };
    if (!isRentalEffective(shop)) return { error: t("errors.rental_disabled") };

    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `kiosk_rental_waitlist:${shopId}:${ip}`,
      10,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const normalizedPhone = normalizePhone(p.customerPhone);
    const entry = await new JoinRentalWaitlistUseCase(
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
      linkCustomer: true,
    });
    const resource = await container.rentalRepository.findResourceById(
      shopId,
      entry.resourceId,
    );

    await container.notificationService.notifyShopOwner(shopId, {
      type: "rental_waitlist_joined",
      title: `มีคิวจองรอใหม่ (ตู้หน้าร้าน): ${resource?.name ?? "เครื่องให้เช่า"}`,
      body: `${entry.customerName} โทร ${entry.customerPhone} · ${formatDateTime(entry.startsAt)}–${formatTime(entry.endsAt)} (${entry.durationMinutes} นาที)`,
      linkUrl: "/shop/rental/bookings",
    });

    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalWaitlistJoined,
      targetType: "rental_waitlist",
      targetId: entry.id,
      shopId,
      ip,
      metadata: {
        kiosk: true,
        resourceId: entry.resourceId,
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        durationMinutes: entry.durationMinutes,
      },
    });
    revalidatePath("/shop/rental/bookings");
    return {
      success: true,
      memberLinked: false,
      waitlist: {
        id: entry.id,
        resourceName: resource?.name ?? "",
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        durationMinutes: entry.durationMinutes,
      },
    };
  } catch (e) {
    return { error: await kioskRentalErrorMessage(e) };
  }
}
