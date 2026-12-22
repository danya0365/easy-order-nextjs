import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import type { Shop } from "@/src/domain/entities";
import { UpdateRentalModuleSettingsUseCase } from "./UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "./CreateRentalResourceUseCase";
import { CreateRentalBookingUseCase } from "./CreateRentalBookingUseCase";
import { ListRentalAvailabilityUseCase } from "./ListRentalAvailabilityUseCase";
import { ListShopRentalBookingsUseCase } from "./ListShopRentalBookingsUseCase";
import { ListUpcomingRentalBookingsUseCase } from "./ListUpcomingRentalBookingsUseCase";
import { ConfirmRentalBookingUseCase } from "./ConfirmRentalBookingUseCase";
import { RejectRentalBookingUseCase } from "./RejectRentalBookingUseCase";
import { MarkRentalBookingDepositPaidUseCase } from "./MarkRentalBookingDepositPaidUseCase";
import { ExpireRentalBookingsUseCase } from "./ExpireRentalBookingsUseCase";
import { JoinRentalWaitlistUseCase } from "./JoinRentalWaitlistUseCase";
import { NotifyRentalWaitlistUseCase } from "./NotifyRentalWaitlistUseCase";
import { ConvertRentalWaitlistUseCase } from "./ConvertRentalWaitlistUseCase";
import { CancelRentalWaitlistUseCase } from "./CancelRentalWaitlistUseCase";
import { CancelCustomerRentalWaitlistUseCase } from "./CancelCustomerRentalWaitlistUseCase";
import { ExpireRentalWaitlistUseCase } from "./ExpireRentalWaitlistUseCase";
import { CheckInRentalBookingUseCase } from "./CheckInRentalBookingUseCase";
import { RentalServiceError } from "./rental-errors";

before(async () => {
  await migrateTestDb();
});

const T0 = new Date("2026-12-22T10:00:00.000Z");
function at(minutes: number): Date {
  return new Date(T0.getTime() + minutes * 60_000);
}

async function rentalShop(
  slug: string,
  opts: {
    promptpayTarget?: string;
    requireApproval?: boolean;
    depositSatang?: number;
  } = {},
): Promise<{ shop: Shop; ownerId: string }> {
  const seeded = await seedShop(slug);
  if (opts.promptpayTarget) {
    await container.shopRepository.updateSettings(seeded.shop.id, {
      promptpayTarget: opts.promptpayTarget,
    });
  }
  await new UpdateRentalModuleSettingsUseCase(container.shopRepository).execute(
    seeded.shop.id,
    {
      rentalEnabled: true,
      rentalBookingRequireApproval: opts.requireApproval ?? false,
      rentalBookingDepositSatang: opts.depositSatang ?? 0,
    },
  );
  const shop = (await container.shopRepository.findById(seeded.shop.id))!;
  return { shop, ownerId: seeded.ownerId };
}

function createResource(shopId: string, name = "PS5 เครื่อง 1") {
  return new CreateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId,
    name,
    hourlyRateSatang: 10_000,
    minimumMinutes: 60,
  });
}

function book(
  shopId: string,
  resourceId: string,
  startsAt: Date,
  durationMinutes: number,
  extra: {
    name?: string;
    phone?: string;
    now?: Date;
    policy?: boolean;
  } = {},
) {
  return new CreateRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.customerRepository,
  ).execute({
    shopId,
    resourceId,
    customerName: extra.name ?? "สมชาย",
    customerPhone: extra.phone ?? "0812345678",
    startsAt: startsAt.toISOString(),
    durationMinutes,
    now: extra.now ?? T0,
    linkCustomer: extra.policy ?? false,
    applyShopBookingPolicy: extra.policy ?? false,
  });
}

function isCode(code: string) {
  return (e: unknown) => e instanceof RentalServiceError && e.code === code;
}

test("pending approval: blocks slot, skips reminder, confirm/reject transitions", async () => {
  const { shop, ownerId } = await rentalShop("wf-approval", {
    requireApproval: true,
  });
  const r1 = await createResource(shop.id);

  const b = await book(shop.id, r1.id, at(60), 60, { policy: true });
  assert.equal(b.status, "pending");
  assert.equal(b.approvalRequired, true);
  assert.equal(b.confirmedAt, null);
  assert.equal(b.depositSatang, 0);
  assert.equal(b.depositStatus, "none");

  // Pending blocks availability and overlapping booking attempts.
  const avail = await new ListRentalAvailabilityUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, date: "2026-12-22", now: T0 });
  assert.equal(avail.resources[0].busy.length, 1);
  await assert.rejects(
    () => book(shop.id, r1.id, at(90), 60),
    isCode("slot_taken"),
  );

  // Pending bookings don't get the check-in reminder yet.
  const reminders = await new ListUpcomingRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(T0);
  assert.equal(reminders.some((x) => x.id === b.id), false);

  // Cannot check in before confirmation.
  await assert.rejects(
    () =>
      new CheckInRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, bookingId: b.id, now: at(70) }),
    isCode("invalid_transition"),
  );

  // Confirm → booked (then it appears in reminders).
  const confirmed = await new ConfirmRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b.id,
    performedBy: ownerId,
    now: at(5),
  });
  assert.equal(confirmed.status, "booked");
  assert.ok(confirmed.confirmedAt);
  const remindersAfter = await new ListUpcomingRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(T0);
  assert.equal(remindersAfter.some((x) => x.id === b.id), true);

  // Shop list puts pending/booked in upcoming.
  const list = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, { now: T0 });
  assert.equal(list.upcoming.some((x) => x.id === b.id), true);

  // Second pending booking → reject frees the slot.
  const b2 = await book(shop.id, r1.id, at(180), 60, { policy: true });
  assert.equal(b2.status, "pending");
  const rejected = await new RejectRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, bookingId: b2.id, performedBy: ownerId });
  assert.equal(rejected.status, "rejected");
  const rebook = await book(shop.id, r1.id, at(180), 60);
  assert.equal(rebook.status, "booked");

  // Confirm after rejection fails; cross-shop access fails.
  await assert.rejects(
    () =>
      new ConfirmRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, bookingId: b2.id }),
    isCode("invalid_transition"),
  );
  const other = await rentalShop("wf-approval-b", { requireApproval: true });
  await assert.rejects(
    () =>
      new ConfirmRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: other.shop.id, bookingId: b.id }),
    isCode("not_found"),
  );
});

test("deposit: requires PromptPay, unpaid holds slot, paid confirms, overdue expires", async () => {
  // Shop without PromptPay cannot enable deposit.
  const noQr = await seedShop("wf-deposit-noqr");
  await assert.rejects(
    () =>
      new UpdateRentalModuleSettingsUseCase(
        container.shopRepository,
      ).execute(noQr.shop.id, { rentalEnabled: true, rentalBookingDepositSatang: 5000 }),
    /PromptPay/,
  );

  const { shop, ownerId } = await rentalShop("wf-deposit", {
    promptpayTarget: "0812345678",
    depositSatang: 5_000,
  });
  const r1 = await createResource(shop.id);

  const b = await book(shop.id, r1.id, at(60), 60, { policy: true });
  assert.equal(b.status, "pending");
  assert.equal(b.depositSatang, 5_000);
  assert.equal(b.depositStatus, "unpaid");
  assert.equal(b.approvalRequired, false);
  assert.ok(b.paymentDueAt);
  assert.equal(
    b.paymentDueAt,
    new Date(T0.getTime() + 60 * 60_000).toISOString(),
  );

  const paid = await new MarkRentalBookingDepositPaidUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b.id,
    method: "promptpay_qr",
    performedBy: ownerId,
    now: at(10),
  });
  assert.equal(paid.status, "booked");
  assert.equal(paid.depositStatus, "paid");
  assert.equal(paid.depositPaymentMethod, "promptpay_qr");
  assert.equal(paid.paymentDueAt, null);

  // Marking paid twice fails.
  await assert.rejects(
    () =>
      new MarkRentalBookingDepositPaidUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({
        shopId: shop.id,
        bookingId: b.id,
        method: "cash",
        now: at(11),
      }),
    isCode("invalid_transition"),
  );

  // Unpaid hold expires after the payment deadline and frees the slot.
  const b2 = await book(shop.id, r1.id, at(180), 60, { policy: true });
  assert.equal(b2.status, "pending");
  const expire = await new ExpireRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(at(180 + 61));
  assert.equal(expire.expired, 1);
  const after = await container.rentalRepository.findBookingById(
    shop.id,
    b2.id,
  );
  assert.equal(after?.status, "expired");
  const rebook = await book(shop.id, r1.id, at(180), 60);
  assert.equal(rebook.status, "booked");
});

test("combined approval + deposit needs both actions to become booked", async () => {
  const { shop, ownerId } = await rentalShop("wf-both", {
    promptpayTarget: "0812345678",
    requireApproval: true,
    depositSatang: 5_000,
  });
  const r1 = await createResource(shop.id);

  const b = await book(shop.id, r1.id, at(60), 60, { policy: true });
  assert.equal(b.status, "pending");
  assert.equal(b.approvalRequired, true);
  assert.equal(b.depositStatus, "unpaid");

  // Confirm first keeps it pending until the deposit is paid.
  const confirmed = await new ConfirmRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b.id,
    performedBy: ownerId,
    now: at(5),
  });
  assert.equal(confirmed.status, "pending");
  assert.ok(confirmed.confirmedAt);

  const paid = await new MarkRentalBookingDepositPaidUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b.id,
    method: "cash",
    performedBy: ownerId,
    now: at(10),
  });
  assert.equal(paid.status, "booked");
  assert.equal(paid.depositStatus, "paid");

  // Opposite order: pay first stays pending, then confirm books it.
  const b2 = await book(shop.id, r1.id, at(180), 60, { policy: true });
  const paid2 = await new MarkRentalBookingDepositPaidUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b2.id,
    method: "promptpay_qr",
    performedBy: ownerId,
    now: at(20),
  });
  assert.equal(paid2.status, "pending");
  assert.equal(paid2.depositStatus, "paid");
  const confirmed2 = await new ConfirmRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b2.id,
    performedBy: ownerId,
    now: at(25),
  });
  assert.equal(confirmed2.status, "booked");
});

test("waitlist: join only busy slots, notify/convert/cancel, tenant isolation, expiry", async () => {
  const { shop, ownerId } = await rentalShop("wf-waitlist");
  const r1 = await createResource(shop.id);
  const r2 = await createResource(shop.id, "PS5 เครื่อง 2");
  const booking = await book(shop.id, r1.id, at(60), 60);

  const join = (resourceId: string, extra: { phone?: string; now?: Date } = {}) =>
    new JoinRentalWaitlistUseCase(
      container.shopRepository,
      container.rentalRepository,
      container.customerRepository,
    ).execute({
      shopId: shop.id,
      resourceId,
      customerName: "สมหญิง รอคิว",
      customerPhone: extra.phone ?? "0822222222",
      startsAt: at(60).toISOString(),
      durationMinutes: 60,
      linkCustomer: true,
      now: extra.now ?? T0,
    });

  // Free slot cannot be waitlisted.
  await assert.rejects(() => join(r2.id), isCode("slot_available"));

  const entry = await join(r1.id);
  assert.equal(entry.status, "waiting");
  assert.ok(entry.customerId);

  // Duplicate active entry returns the same row.
  const dup = await join(r1.id);
  assert.equal(dup.id, entry.id);

  // Shop list flags the slot as still busy.
  const before = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, { now: T0 });
  assert.equal(before.waitlist.length, 1);
  assert.equal(before.waitlist[0].slotFree, false);

  // Notify marks notified.
  const notified = await new NotifyRentalWaitlistUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, waitlistId: entry.id, now: at(5) });
  assert.equal(notified.status, "notified");
  assert.ok(notified.notifiedAt);

  // Cancel the blocking booking → waitlist slot becomes free and converts.
  await container.rentalRepository.updateBookingStatus(
    shop.id,
    booking.id,
    "cancelled",
    { updatedBy: ownerId },
  );
  const after = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, { now: T0 });
  assert.equal(after.waitlist[0].slotFree, true);

  const converted = await new ConvertRentalWaitlistUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.customerRepository,
  ).execute({
    shopId: shop.id,
    waitlistId: entry.id,
    performedBy: ownerId,
    now: at(10),
  });
  assert.equal(converted.waitlist.status, "converted");
  assert.equal(converted.waitlist.convertedBookingId, converted.booking.id);
  assert.equal(converted.booking.status, "booked");
  assert.equal(converted.booking.customerId, entry.customerId);
  assert.equal(converted.booking.startsAt, entry.startsAt);

  // Converting again fails.
  await assert.rejects(
    () =>
      new ConvertRentalWaitlistUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, waitlistId: entry.id, now: at(11) }),
    isCode("invalid_transition"),
  );

  // Customer self-cancel requires the matching member device; expiry cleans up.
  await container.rentalRepository.updateBookingStatus(
    shop.id,
    converted.booking.id,
    "cancelled",
    { updatedBy: ownerId },
  );
  // Re-block the slot so the next waitlist joins are accepted.
  await book(shop.id, r1.id, at(60), 60);
  const entry2 = await join(r1.id, { phone: "0833333333" });
  const device = await container.customerDeviceRepository.create(
    entry2.customerId!,
  );
  const cancelled = await new CancelCustomerRentalWaitlistUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    container.rentalRepository,
  ).execute({
    slug: shop.slug,
    token: device.token,
    waitlistId: entry2.id,
    now: at(15),
  });
  assert.equal(cancelled.status, "cancelled");

  const entry3 = await join(r1.id, { phone: "0844444444" });
  const expired = await new ExpireRentalWaitlistUseCase(
    container.rentalRepository,
  ).execute(at(130));
  assert.equal(expired.expired, 1);
  assert.equal(
    (await container.rentalRepository.findWaitlistEntryById(shop.id, entry3.id))
      ?.status,
    "expired",
  );

  // Tenant isolation: shop B cannot touch shop A's waitlist.
  const other = await rentalShop("wf-waitlist-b");
  const otherRes = await createResource(other.shop.id);
  await book(other.shop.id, otherRes.id, at(60), 60);
  const otherEntry = await new JoinRentalWaitlistUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: other.shop.id,
    resourceId: otherRes.id,
    customerName: "อื่น",
    customerPhone: "0855555555",
    startsAt: at(60).toISOString(),
    durationMinutes: 60,
    now: T0,
  });
  await assert.rejects(
    () =>
      new CancelRentalWaitlistUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, waitlistId: otherEntry.id }),
    isCode("not_found"),
  );
  await assert.rejects(
    () =>
      new NotifyRentalWaitlistUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, waitlistId: otherEntry.id }),
    isCode("not_found"),
  );
});
