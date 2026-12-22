import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";
import { creditDayOf } from "@/src/domain/services/credit";
import { UpdateRentalModuleSettingsUseCase } from "@/src/application/use-cases/rental/UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "@/src/application/use-cases/rental/CreateRentalResourceUseCase";

// --- Mock the Next request-context modules the public actions import. --------
const cookiesMap = new Map<string, string>();
const cookieStore = {
  get: (name: string) =>
    cookiesMap.has(name) ? { value: cookiesMap.get(name) } : undefined,
  set: (name: string, value: string) => {
    cookiesMap.set(name, value);
  },
  delete: (name: string) => {
    cookiesMap.delete(name);
  },
};
const headerStore = new Map<string, string>([
  ["x-forwarded-for", "203.0.113.42"],
]);

mock.module("next/headers", {
  namedExports: {
    cookies: async () => cookieStore,
    headers: async () => headerStore,
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next-intl/server", {
  namedExports: { getTranslations: async () => (key: string) => key },
});
ensurePathAliases();

type Actions = typeof import("./public-rental-actions");
let actions: Actions;

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

before(async () => {
  await migrateTestDb();
  actions = await import("./public-rental-actions");
});

beforeEach(() => {
  cookiesMap.clear();
  global.fetch = (async () => new Response("", { status: 200 })) as typeof fetch;
});

async function setup(slug: string) {
  const { shop, ownerId } = await seedShop(slug);
  await new UpdateRentalModuleSettingsUseCase(container.shopRepository).execute(
    shop.id,
    { rentalEnabled: true },
  );
  const resource = await new CreateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    name: "PS5 เครื่อง 1",
    hourlyRateSatang: 10_000,
    minimumMinutes: 60,
  });
  const date = addDays(creditDayOf(new Date(), "00:00"), 1);
  return { shop, ownerId, resource, date };
}

test("public booking: links member device, notifies owner, and customer can cancel", async () => {
  const { shop, ownerId, resource, date } = await setup("public-rental-act");
  const res = await actions.createPublicRentalBookingAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "สมชาย จองเกม",
    customerPhone: "081-234-5678",
  });
  assert.equal(res.error, undefined);
  assert.equal(res.success, true);
  assert.equal(res.memberLinked, true);
  assert.equal(res.booking?.resourceName, "PS5 เครื่อง 1");

  // Device cookie is now bound to the booking customer.
  const cookie = cookiesMap.get(`eo_member_${shop.slug}`);
  assert.ok(cookie);
  const bound = await container.customerDeviceRepository.findByToken(cookie!);
  assert.equal(bound?.customer.shopId, shop.id);
  assert.equal(bound?.customer.phone, "0812345678");

  // Owner gets an in-app notification for the new booking.
  const notes = await container.notificationRepository.listByUser(ownerId);
  const created = notes.filter((n) => n.type === "rental_booking_created");
  assert.equal(created.length, 1);
  assert.equal(created[0].linkUrl, "/shop/rental/bookings");
  assert.ok(created[0].title.includes("PS5 เครื่อง 1"));
  assert.ok(created[0].body.includes("0812345678"));
  assert.ok(created[0].body.includes("สมชาย จองเกม"));

  const list = await container.rentalRepository.listBookingsByShop(shop.id);
  assert.equal(list.length, 1);
  const booking = list[0];
  assert.equal(booking.status, "booked");
  assert.equal(booking.customerId, bound?.customer.id);

  // Customer cancels own booking using the cookie.
  const cancel = await actions.cancelPublicRentalBookingAction({
    slug: shop.slug,
    bookingId: booking.id,
  });
  assert.equal(cancel.error, undefined);
  assert.equal(cancel.success, true);
  const after = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(after?.status, "cancelled");

  // Cancelling again is rejected.
  const again = await actions.cancelPublicRentalBookingAction({
    slug: shop.slug,
    bookingId: booking.id,
  });
  assert.ok(again.error);

  // Without the member cookie, another booking cannot be cancelled.
  const second = await actions.createPublicRentalBookingAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "16:00",
    durationMinutes: 60,
    customerName: "สมชาย จองเกม",
    customerPhone: "0812345678",
  });
  assert.equal(second.success, true);
  const list2 = await container.rentalRepository.listBookingsByShop(shop.id);
  const secondBooking = list2.find((b) => b.status === "booked")!;
  cookiesMap.delete(`eo_member_${shop.slug}`);
  const noCookie = await actions.cancelPublicRentalBookingAction({
    slug: shop.slug,
    bookingId: secondBooking.id,
  });
  assert.ok(noCookie.error);
  assert.equal(
    (await container.rentalRepository.findBookingById(shop.id, secondBooking.id))
      ?.status,
    "booked",
  );
});

test("public booking with deposit returns PromptPay QR and member can re-fetch it", async () => {
  const { shop, resource, date } = await setup("public-rental-deposit");
  await container.shopRepository.updateSettings(shop.id, {
    promptpayTarget: "0812345678",
  });
  await new UpdateRentalModuleSettingsUseCase(container.shopRepository).execute(
    shop.id,
    { rentalEnabled: true, rentalBookingDepositSatang: 5_000 },
  );

  const res = await actions.createPublicRentalBookingAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "สมชาย มัดจำ",
    customerPhone: "0812345678",
  });
  assert.equal(res.error, undefined);
  assert.equal(res.success, true);
  assert.equal(res.booking?.status, "pending");
  assert.equal(res.booking?.depositStatus, "unpaid");
  assert.equal(res.booking?.depositSatang, 5_000);
  assert.ok(res.booking?.paymentDueAt);
  assert.ok(res.qrDataUrl?.startsWith("data:image/png;base64,"));

  const bookingId = res.booking!.id;
  const qr = await actions.getPublicRentalDepositQrAction({
    slug: shop.slug,
    bookingId,
  });
  assert.equal(qr.error, undefined);
  assert.equal(qr.depositSatang, 5_000);
  assert.ok(qr.qrDataUrl?.startsWith("data:image/png;base64,"));

  // Without the member cookie the QR cannot be fetched.
  cookiesMap.delete(`eo_member_${shop.slug}`);
  const denied = await actions.getPublicRentalDepositQrAction({
    slug: shop.slug,
    bookingId,
  });
  assert.ok(denied.error);
});

test("public waitlist: joins a busy slot, rejects a free slot, and customer can cancel", async () => {
  const { shop, ownerId, resource, date } = await setup("public-rental-waitlist");
  const booking = await actions.createPublicRentalBookingAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "คนจองก่อน",
    customerPhone: "0899999999",
  });
  assert.equal(booking.success, true);

  const busy = await actions.joinPublicRentalWaitlistAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "สมหญิง รอคิว",
    customerPhone: "0822222222",
  });
  assert.equal(busy.error, undefined);
  assert.equal(busy.success, true);
  assert.equal(busy.waitlist?.resourceName, "PS5 เครื่อง 1");

  const notes = await container.notificationRepository.listByUser(ownerId);
  assert.equal(
    notes.filter((n) => n.type === "rental_waitlist_joined").length,
    1,
  );

  const free = await actions.joinPublicRentalWaitlistAction({
    slug: shop.slug,
    resourceId: resource.id,
    date,
    time: "16:00",
    durationMinutes: 60,
    customerName: "สมหญิง รอคิว",
    customerPhone: "0822222222",
  });
  assert.ok(free.error);

  const cancel = await actions.cancelPublicRentalWaitlistAction({
    slug: shop.slug,
    waitlistId: busy.waitlist!.id,
  });
  assert.equal(cancel.error, undefined);
  assert.equal(cancel.success, true);
  const entries = await container.rentalRepository.listWaitlistByShop(shop.id);
  assert.equal(
    entries.find((e) => e.id === busy.waitlist!.id)?.status,
    "cancelled",
  );
});
