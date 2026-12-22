"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { CreateRentalBookingUseCase } from "@/src/application/use-cases/rental/CreateRentalBookingUseCase";
import { CancelCustomerRentalBookingUseCase } from "@/src/application/use-cases/rental/CancelCustomerRentalBookingUseCase";
import { LinkOrderCustomerDeviceUseCase } from "@/src/application/use-cases/member/LinkOrderCustomerDeviceUseCase";
import {
  getMemberToken,
  setMemberCookie,
} from "@/src/infrastructure/auth/member";
import {
  RentalServiceError,
  type RentalErrorCode,
} from "@/src/application/use-cases/rental/rental-errors";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bangkokLocalToIso } from "@/src/presentation/lib/bangkok-time";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import {
  isValidThaiPhone,
  normalizePhone,
} from "@/src/domain/services/phone";

export interface PublicRentalBookingState {
  error?: string;
  success?: boolean;
  booking?: {
    resourceName: string;
    startsAt: string;
    endsAt: string;
    durationMinutes: number;
  };
  /** True when this device is now bound to the booking customer (can manage/cancel). */
  memberLinked?: boolean;
}

export interface PublicRentalCancelState {
  error?: string;
  success?: boolean;
}

const publicBookingSchema = z.object({
  slug: z.string().min(1).max(120),
  resourceId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(480),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().min(1).max(30),
  note: z.string().trim().max(300).optional().nullable(),
});

export type PublicRentalBookingInput = z.infer<typeof publicBookingSchema>;

async function publicBookingErrorMessage(e: unknown): Promise<string> {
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
 * Public (no login): create an advance booking from the shop's customer page.
 * Shop is resolved from the slug, the resource must belong to that shop, and
 * the request is rate-limited per IP.
 */
export async function createPublicRentalBookingAction(
  input: PublicRentalBookingInput,
): Promise<PublicRentalBookingState> {
  const t = await getTranslations("rental");
  const parsed = publicBookingSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  if (!isValidThaiPhone(p.customerPhone)) {
    return { error: t("errors.invalid_input") };
  }
  try {
    const shop = await container.shopRepository.findBySlug(p.slug);
    if (!shop) return { error: t("errors.not_found") };
    if (!isRentalEffective(shop)) {
      return { error: t("errors.rental_disabled") };
    }
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `public_rental_booking:${shop.id}:${ip}`,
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
      shopId: shop.id,
      resourceId: p.resourceId,
      customerName: p.customerName,
      customerPhone: normalizedPhone,
      startsAt,
      durationMinutes: p.durationMinutes,
      note: p.note || null,
      createdBy: null,
      linkCustomer: true,
    });
    const resource = await container.rentalRepository.findResourceById(
      shop.id,
      booking.resourceId,
    );

    // Remember this device for the booking customer so they can view/cancel
    // their own booking on this page. Fail-soft — never fails the booking.
    let memberLinked = false;
    try {
      const link = await new LinkOrderCustomerDeviceUseCase(
        container.customerDeviceRepository,
      ).execute({
        shopId: shop.id,
        mode: "auto",
        customerId: booking.customerId ?? null,
        consent: false,
        currentToken: await getMemberToken(p.slug),
      });
      if (link) await setMemberCookie(p.slug, link.token);
      memberLinked = !!booking.customerId;
    } catch {
      /* ignore — linking is a convenience */
    }

    await container.notificationService.notifyShopOwner(shop.id, {
      type: "rental_booking_created",
      title: `มีการจองใหม่: ${resource?.name ?? "เครื่องให้เช่า"}`,
      body: `${booking.customerName} โทร ${booking.customerPhone} · ${formatDateTime(booking.startsAt)}–${formatTime(booking.endsAt)} (${booking.durationMinutes} นาที)`,
      linkUrl: "/shop/rental/bookings",
    });

    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalBookingCreated,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId: shop.id,
      ip,
      metadata: {
        public: true,
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        durationMinutes: booking.durationMinutes,
      },
    });
    revalidatePath(`/s/${p.slug}/rental`);
    revalidatePath("/shop/rental/bookings");
    return {
      success: true,
      memberLinked,
      booking: {
        resourceName: resource?.name ?? "",
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        durationMinutes: booking.durationMinutes,
      },
    };
  } catch (e) {
    return { error: await publicBookingErrorMessage(e) };
  }
}

const publicCancelSchema = z.object({
  slug: z.string().min(1).max(120),
  bookingId: z.string().min(1),
});

/**
 * Public (no login): a customer cancels their own booking. Identity comes only
 * from the httpOnly member cookie; rate-limited per shop+IP.
 */
export async function cancelPublicRentalBookingAction(input: {
  slug: string;
  bookingId: string;
}): Promise<PublicRentalCancelState> {
  const t = await getTranslations("rental");
  const parsed = publicCancelSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  try {
    const shop = await container.shopRepository.findBySlug(p.slug);
    if (!shop) return { error: t("errors.not_found") };
    if (!isRentalEffective(shop)) {
      return { error: t("errors.rental_disabled") };
    }
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `public_rental_cancel:${shop.id}:${ip}`,
      20,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const token = await getMemberToken(p.slug);
    const booking = await new CancelCustomerRentalBookingUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.rentalRepository,
    ).execute({
      slug: p.slug,
      token,
      bookingId: p.bookingId,
    });
    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalBookingCustomerCancelled,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId: shop.id,
      ip,
      metadata: {
        public: true,
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
      },
    });
    revalidatePath(`/s/${p.slug}/rental`);
    revalidatePath("/shop/rental/bookings");
    return { success: true };
  } catch (e) {
    return { error: await publicBookingErrorMessage(e) };
  }
}
