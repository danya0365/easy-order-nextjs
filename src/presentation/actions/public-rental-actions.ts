"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import type {
  RentalBookingStatus,
  RentalDepositStatus,
} from "@/src/domain/entities";
import { CreateRentalBookingUseCase } from "@/src/application/use-cases/rental/CreateRentalBookingUseCase";
import { CancelCustomerRentalBookingUseCase } from "@/src/application/use-cases/rental/CancelCustomerRentalBookingUseCase";
import { RescheduleCustomerRentalBookingUseCase } from "@/src/application/use-cases/rental/RescheduleCustomerRentalBookingUseCase";
import { JoinRentalWaitlistUseCase } from "@/src/application/use-cases/rental/JoinRentalWaitlistUseCase";
import { CancelCustomerRentalWaitlistUseCase } from "@/src/application/use-cases/rental/CancelCustomerRentalWaitlistUseCase";
import { GetCustomerRentalDepositUseCase } from "@/src/application/use-cases/rental/GetCustomerRentalDepositUseCase";
import { LinkOrderCustomerDeviceUseCase } from "@/src/application/use-cases/member/LinkOrderCustomerDeviceUseCase";
import { renderPromptPayQR } from "@/src/infrastructure/services/promptpay";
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
    id: string;
    resourceName: string;
    startsAt: string;
    endsAt: string;
    durationMinutes: number;
    status: RentalBookingStatus;
    approvalRequired: boolean;
    depositSatang: number;
    depositStatus: RentalDepositStatus;
    paymentDueAt: string | null;
  };
  /** PromptPay QR for an unpaid required deposit. */
  qrDataUrl?: string;
  /** True when this device is now bound to the booking customer (can manage/cancel). */
  memberLinked?: boolean;
}

export interface PublicRentalCancelState {
  error?: string;
  success?: boolean;
}

export interface PublicRentalWaitlistState {
  error?: string;
  success?: boolean;
  waitlist?: {
    id: string;
    resourceName: string;
    startsAt: string;
    endsAt: string;
    durationMinutes: number;
  };
  memberLinked?: boolean;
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
      applyShopBookingPolicy: true,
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
        /* QR rendering is best-effort; the customer can retry from their bookings */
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
    await container.notificationService.notifyShopOwner(shop.id, {
      type: "rental_booking_created",
      title: `มีการจองใหม่${booking.status === "pending" ? " (รอดำเนินการ)" : ""}: ${resource?.name ?? "เครื่องให้เช่า"}`,
      body: `${booking.customerName} โทร ${booking.customerPhone} · ${formatDateTime(booking.startsAt)}–${formatTime(booking.endsAt)} (${booking.durationMinutes} นาที)${pendingHint}`,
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
    return { error: await publicBookingErrorMessage(e) };
  }
}

const publicWaitlistSchema = publicBookingSchema;

export type PublicRentalWaitlistInput = z.infer<typeof publicWaitlistSchema>;

/**
 * Public (no login): join the waitlist for a busy slot. Shop is resolved from
 * the slug, resource must belong to that shop, and the request is rate-limited.
 */
export async function joinPublicRentalWaitlistAction(
  input: PublicRentalWaitlistInput,
): Promise<PublicRentalWaitlistState> {
  const t = await getTranslations("rental");
  const parsed = publicWaitlistSchema.safeParse(input);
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
      `public_rental_waitlist:${shop.id}:${ip}`,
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
      shopId: shop.id,
      resourceId: p.resourceId,
      customerName: p.customerName,
      customerPhone: normalizedPhone,
      startsAt,
      durationMinutes: p.durationMinutes,
      note: p.note || null,
      linkCustomer: true,
    });
    const resource = await container.rentalRepository.findResourceById(
      shop.id,
      entry.resourceId,
    );

    let memberLinked = false;
    try {
      const link = await new LinkOrderCustomerDeviceUseCase(
        container.customerDeviceRepository,
      ).execute({
        shopId: shop.id,
        mode: "auto",
        customerId: entry.customerId ?? null,
        consent: false,
        currentToken: await getMemberToken(p.slug),
      });
      if (link) await setMemberCookie(p.slug, link.token);
      memberLinked = !!entry.customerId;
    } catch {
      /* ignore — linking is a convenience */
    }

    await container.notificationService.notifyShopOwner(shop.id, {
      type: "rental_waitlist_joined",
      title: `มีคิวจองรอใหม่: ${resource?.name ?? "เครื่องให้เช่า"}`,
      body: `${entry.customerName} โทร ${entry.customerPhone} · ${formatDateTime(entry.startsAt)}–${formatTime(entry.endsAt)} (${entry.durationMinutes} นาที)`,
      linkUrl: "/shop/rental/bookings",
    });

    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalWaitlistJoined,
      targetType: "rental_waitlist",
      targetId: entry.id,
      shopId: shop.id,
      ip,
      metadata: {
        public: true,
        resourceId: entry.resourceId,
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        durationMinutes: entry.durationMinutes,
      },
    });
    revalidatePath(`/s/${p.slug}/rental`);
    revalidatePath("/shop/rental/bookings");
    return {
      success: true,
      memberLinked,
      waitlist: {
        id: entry.id,
        resourceName: resource?.name ?? "",
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        durationMinutes: entry.durationMinutes,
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
      container.notificationService,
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

const publicWaitlistCancelSchema = z.object({
  slug: z.string().min(1).max(120),
  waitlistId: z.string().min(1),
});

/** Public (no login): cancel own waitlist entry (member cookie identity). */
export async function cancelPublicRentalWaitlistAction(input: {
  slug: string;
  waitlistId: string;
}): Promise<PublicRentalCancelState> {
  const t = await getTranslations("rental");
  const parsed = publicWaitlistCancelSchema.safeParse(input);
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
      `public_rental_waitlist_cancel:${shop.id}:${ip}`,
      20,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const token = await getMemberToken(p.slug);
    const entry = await new CancelCustomerRentalWaitlistUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.rentalRepository,
    ).execute({
      slug: p.slug,
      token,
      waitlistId: p.waitlistId,
    });
    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalWaitlistCancelled,
      targetType: "rental_waitlist",
      targetId: entry.id,
      shopId: shop.id,
      ip,
      metadata: { public: true, resourceId: entry.resourceId, startsAt: entry.startsAt },
    });
    revalidatePath(`/s/${p.slug}/rental`);
    revalidatePath("/shop/rental/bookings");
    return { success: true };
  } catch (e) {
    return { error: await publicBookingErrorMessage(e) };
  }
}

/** Public (member cookie): fetch the PromptPay QR for an unpaid booking deposit. */
export async function getPublicRentalDepositQrAction(input: {
  slug: string;
  bookingId: string;
}): Promise<{
  qrDataUrl?: string;
  depositSatang?: number;
  paymentDueAt?: string | null;
  error?: string;
}> {
  const t = await getTranslations("rental");
  const parsed = z
    .object({ slug: z.string().min(1).max(120), bookingId: z.string().min(1) })
    .safeParse(input);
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
      `public_rental_deposit_qr:${shop.id}:${ip}`,
      30,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const { shop: resolvedShop, booking } =
      await new GetCustomerRentalDepositUseCase(
        container.shopRepository,
        container.customerDeviceRepository,
        container.rentalRepository,
      ).execute({
        slug: p.slug,
        token: await getMemberToken(p.slug),
        bookingId: p.bookingId,
      });
    if (!resolvedShop.promptpayTarget) {
      return { error: t("errors.promptpay_unavailable") };
    }
    const qrDataUrl = await renderPromptPayQR(
      resolvedShop.promptpayTarget,
      booking.depositSatang,
    );
    return {
      qrDataUrl,
      depositSatang: booking.depositSatang,
      paymentDueAt: booking.paymentDueAt,
    };
  } catch (e) {
    return { error: await publicBookingErrorMessage(e) };
  }
}

const publicRescheduleSchema = z.object({
  slug: z.string().min(1).max(120),
  bookingId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(480),
});

export type PublicRentalRescheduleInput = z.infer<
  typeof publicRescheduleSchema
>;

/** Public (no login): reschedule own booking (member cookie identity). */
export async function reschedulePublicRentalBookingAction(
  input: PublicRentalRescheduleInput,
): Promise<PublicRentalCancelState> {
  const t = await getTranslations("rental");
  const parsed = publicRescheduleSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  const p = parsed.data;
  const startsAt = bangkokLocalToIso(`${p.date}T${p.time}`);
  if (!startsAt) return { error: t("errors.invalid_input") };
  try {
    const shop = await container.shopRepository.findBySlug(p.slug);
    if (!shop) return { error: t("errors.not_found") };
    if (!isRentalEffective(shop)) {
      return { error: t("errors.rental_disabled") };
    }
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `public_rental_reschedule:${shop.id}:${ip}`,
      20,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const token = await getMemberToken(p.slug);
    const booking = await new RescheduleCustomerRentalBookingUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.rentalRepository,
      container.notificationService,
    ).execute({
      slug: p.slug,
      token,
      bookingId: p.bookingId,
      startsAt,
      durationMinutes: p.durationMinutes,
    });
    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.rentalBookingRescheduled,
      targetType: "rental_booking",
      targetId: booking.id,
      shopId: shop.id,
      ip,
      metadata: {
        public: true,
        resourceId: booking.resourceId,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        rescheduleCount: booking.rescheduleCount,
      },
    });
    revalidatePath(`/s/${p.slug}/rental`);
    revalidatePath("/shop/rental/bookings");
    return { success: true };
  } catch (e) {
    return { error: await publicBookingErrorMessage(e) };
  }
}
