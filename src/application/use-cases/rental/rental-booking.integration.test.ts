import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import type { Shop } from "@/src/domain/entities";
import { UpdateRentalModuleSettingsUseCase } from "./UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "./CreateRentalResourceUseCase";
import { StartRentalSessionUseCase } from "./StartRentalSessionUseCase";
import { CreateRentalBookingUseCase } from "./CreateRentalBookingUseCase";
import { ListRentalAvailabilityUseCase } from "./ListRentalAvailabilityUseCase";
import { ListShopRentalBookingsUseCase } from "./ListShopRentalBookingsUseCase";
import { CheckInRentalBookingUseCase } from "./CheckInRentalBookingUseCase";
import { CancelRentalBookingUseCase } from "./CancelRentalBookingUseCase";
import { RentalServiceError } from "./rental-errors";

before(async () => {
  await migrateTestDb();
});

const T0 = new Date("2026-12-22T10:00:00.000Z");
function at(minutes: number): Date {
  return new Date(T0.getTime() + minutes * 60_000);
}

async function rentalShop(slug: string): Promise<{ shop: Shop; ownerId: string }> {
  const seeded = await seedShop(slug);
  await new UpdateRentalModuleSettingsUseCase(
    container.shopRepository,
  ).execute(seeded.shop.id, { rentalEnabled: true });
  const shop = (await container.shopRepository.findById(seeded.shop.id))!;
  return { shop, ownerId: seeded.ownerId };
}

function createResource(
  shopId: string,
  extra: { name?: string; hourlyRateSatang?: number; minimumMinutes?: number } = {},
) {
  return new CreateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId,
    name: extra.name ?? "PS5 เครื่อง 1",
    hourlyRateSatang: extra.hourlyRateSatang ?? 10_000,
    minimumMinutes: extra.minimumMinutes ?? 60,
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
    customerId?: string | null;
    linkCustomer?: boolean;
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
    customerId: extra.customerId ?? null,
    linkCustomer: extra.linkCustomer ?? false,
  });
}

function availability(shopId: string, date = "2026-12-22", now = T0) {
  return new ListRentalAvailabilityUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId, date, now });
}

function isCode(code: string) {
  return (e: unknown) =>
    e instanceof RentalServiceError && e.code === code;
}

test("booking: validates window, rejects overlaps, allows adjacent slots and other resources", async () => {
  const { shop } = await rentalShop("booking-create");
  const r1 = await createResource(shop.id, { name: "PS5 #1" });
  const r2 = await createResource(shop.id, { name: "PS5 #2" });

  const b1 = await book(shop.id, r1.id, at(60), 60);
  assert.equal(b1.status, "booked");
  assert.equal(b1.resourceId, r1.id);
  assert.equal(b1.customerName, "สมชาย");
  assert.equal(b1.customerPhone, "0812345678");
  assert.equal(b1.startsAt, at(60).toISOString());
  assert.equal(b1.endsAt, at(120).toISOString());
  assert.equal(b1.durationMinutes, 60);
  assert.equal(b1.sessionId, null);

  // Overlapping booking on the same resource is rejected.
  await assert.rejects(
    () => book(shop.id, r1.id, at(90), 60),
    isCode("slot_taken"),
  );
  // Adjacent slot is allowed.
  const b2 = await book(shop.id, r1.id, at(120), 60);
  assert.equal(b2.startsAt, at(120).toISOString());
  // Same time on another resource is allowed.
  const b3 = await book(shop.id, r2.id, at(90), 60);
  assert.equal(b3.resourceId, r2.id);

  // Validation errors.
  await assert.rejects(() => book(shop.id, r1.id, at(-60), 60), isCode("invalid_input"));
  await assert.rejects(() => book(shop.id, r1.id, at(180), 15), isCode("invalid_input"));
  await assert.rejects(() => book(shop.id, r1.id, at(180), 600), isCode("invalid_input"));
  await assert.rejects(
    () => book(shop.id, r1.id, at(31 * 24 * 60), 60),
    isCode("invalid_input"),
  );

  // Inactive resource.
  const r3 = await createResource(shop.id, { name: "PS5 #3" });
  await container.rentalRepository.updateResource(shop.id, r3.id, {
    isActive: false,
  });
  await assert.rejects(
    () => book(shop.id, r3.id, at(180), 60),
    isCode("resource_inactive"),
  );

  // Tenant isolation: shop B cannot book shop A's resource.
  const b = await rentalShop("booking-create-b");
  await assert.rejects(
    () => book(b.shop.id, r1.id, at(180), 60),
    isCode("not_found"),
  );
});

test("booking: active session blocks overlapping slots and availability exposes only busy intervals", async () => {
  const { shop } = await rentalShop("booking-session");
  const r1 = await createResource(shop.id, { name: "PS5 #1" });
  const r2 = await createResource(shop.id, { name: "PS5 #2" });

  await new StartRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.customerRepository,
  ).execute({
    shopId: shop.id,
    resourceId: r1.id,
    customerName: "ลูกค้าปัจจุบัน",
    customerPhone: "0899999999",
    plannedEndAt: at(60).toISOString(),
    now: T0,
  });

  // Overlaps the running session's planned window.
  await assert.rejects(
    () => book(shop.id, r1.id, at(30), 60),
    isCode("slot_unavailable"),
  );
  // Adjacent after the session ends is fine.
  const b = await book(shop.id, r1.id, at(60), 60, {
    name: "ลูกค้าจอง",
    phone: "0811111111",
  });
  assert.equal(b.startsAt, at(60).toISOString());

  // Another shop's resource/booking must not appear.
  const other = await rentalShop("booking-session-b");
  const otherRes = await createResource(other.shop.id, { name: "PS5 อื่น" });

  const avail = await availability(shop.id);
  assert.equal(avail.date, "2026-12-22");
  assert.equal(avail.resources.length, 2);
  const r1Avail = avail.resources.find((x) => x.resource.id === r1.id)!;
  assert.equal(r1Avail.busy.length, 2);
  assert.equal(r1Avail.busy[0].kind, "session");
  assert.equal(r1Avail.busy[0].startsAt, T0.toISOString());
  assert.equal(r1Avail.busy[0].endsAt, at(60).toISOString());
  assert.equal(r1Avail.busy[1].kind, "booking");
  assert.equal(r1Avail.busy[1].startsAt, at(60).toISOString());
  assert.equal(r1Avail.busy[1].endsAt, at(120).toISOString());
  const r2Avail = avail.resources.find((x) => x.resource.id === r2.id)!;
  assert.equal(r2Avail.busy.length, 0);
  assert.equal(avail.resources.some((x) => x.resource.id === otherRes.id), false);

  // Public availability must not leak customer PII.
  const serialized = JSON.stringify(avail);
  assert.equal(serialized.includes("ลูกค้าปัจจุบัน"), false);
  assert.equal(serialized.includes("0899999999"), false);
  assert.equal(serialized.includes("ลูกค้าจอง"), false);
  assert.equal(serialized.includes("0811111111"), false);

  // Availability for another Bangkok day is empty.
  const tomorrow = await availability(shop.id, "2026-12-23");
  assert.equal(tomorrow.resources.every((x) => x.busy.length === 0), true);

  // Rental gate off → availability hidden.
  const off = await seedShop("booking-off");
  await assert.rejects(
    () => availability(off.shop.id),
    isCode("rental_disabled"),
  );
});

test("booking: check-in starts a session from the booking and is idempotent-safe", async () => {
  const { shop, ownerId } = await rentalShop("booking-checkin");
  const r1 = await createResource(shop.id, {
    name: "PS5 #1",
    hourlyRateSatang: 12_000,
    minimumMinutes: 60,
  });
  const b = await book(shop.id, r1.id, at(60), 90, {
    name: "สมหญิง",
    phone: "0822222222",
  });

  // Check in at at(75) — still before the booking ends.
  const result = await new CheckInRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b.id,
    performedBy: ownerId,
    now: at(75),
  });
  assert.equal(result.booking.status, "seated");
  assert.equal(result.booking.sessionId, result.session.id);
  assert.equal(result.session.status, "active");
  assert.equal(result.session.resourceId, r1.id);
  assert.equal(result.session.startedAt, at(75).toISOString());
  assert.equal(result.session.plannedEndAt, b.endsAt);
  assert.equal(result.session.customerName, "สมหญิง");
  assert.equal(result.session.customerPhone, "0822222222");
  assert.equal(result.session.rateSnapshotSatang, 12_000);
  assert.equal(result.session.minimumMinutesSnapshot, 60);

  // Same booking cannot be checked in twice.
  await assert.rejects(
    () =>
      new CheckInRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, bookingId: b.id, now: at(80) }),
    isCode("invalid_transition"),
  );

  // Another booking for the same resource cannot start while the session runs.
  const b2 = await book(shop.id, r1.id, at(180), 60, {
    now: T0,
  });
  await assert.rejects(
    () =>
      new CheckInRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, bookingId: b2.id, now: at(190) }),
    isCode("resource_busy"),
  );

  // Cross-shop check-in cannot see the booking.
  const other = await rentalShop("booking-checkin-b");
  await assert.rejects(
    () =>
      new CheckInRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: other.shop.id, bookingId: b2.id, now: at(190) }),
    isCode("not_found"),
  );
});

test("booking: cancel/no-show release the slot and list upcoming vs history", async () => {
  const { shop, ownerId } = await rentalShop("booking-cancel");
  const r1 = await createResource(shop.id);

  const b1 = await book(shop.id, r1.id, at(60), 60);
  const cancelled = await new CancelRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b1.id,
    status: "cancelled",
    performedBy: ownerId,
  });
  assert.equal(cancelled.status, "cancelled");
  // Cancelling again is idempotent.
  const again = await new CancelRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b1.id,
    status: "cancelled",
    performedBy: ownerId,
  });
  assert.equal(again.status, "cancelled");

  // Released slot can be re-booked.
  const rebooked = await book(shop.id, r1.id, at(60), 60);
  assert.equal(rebooked.status, "booked");

  // No-show transition.
  const b3 = await book(shop.id, r1.id, at(300), 60);
  const noShow = await new CancelRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    bookingId: b3.id,
    status: "no_show",
    performedBy: ownerId,
  });
  assert.equal(noShow.status, "no_show");
  await assert.rejects(
    () =>
      new CheckInRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, bookingId: b3.id, now: at(310) }),
    isCode("invalid_transition"),
  );

  // Seated booking cannot be cancelled.
  const b4 = await book(shop.id, r1.id, at(600), 60);
  await new CheckInRentalBookingUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, bookingId: b4.id, now: at(610) });
  await assert.rejects(
    () =>
      new CancelRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({
        shopId: shop.id,
        bookingId: b4.id,
        status: "cancelled",
        performedBy: ownerId,
      }),
    isCode("invalid_transition"),
  );

  // Shop list partitions upcoming vs history.
  const list = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, { now: at(0) });
  assert.equal(list.resources.length, 1);
  assert.equal(list.upcoming.some((x) => x.id === rebooked.id), true);
  assert.equal(list.upcoming.some((x) => x.id === b4.id), true);
  assert.equal(list.history.some((x) => x.id === b1.id), true);
  assert.equal(list.history.some((x) => x.id === b3.id), true);
  assert.equal(list.upcoming.every((x) => x.status === "booked" || x.status === "seated"), true);

  // Cross-shop cancel cannot touch this booking.
  const other = await rentalShop("booking-cancel-b");
  await assert.rejects(
    () =>
      new CancelRentalBookingUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({
        shopId: other.shop.id,
        bookingId: rebooked.id,
        status: "cancelled",
      }),
    isCode("not_found"),
  );
});

test("booking: linkCustomer resolves the shop customer only after validation", async () => {
  const { shop } = await rentalShop("booking-customer");
  const r1 = await createResource(shop.id);

  // Invalid request must not create a customer record.
  await assert.rejects(
    () =>
      book(shop.id, r1.id, at(-60), 60, {
        name: "ไม่ควรถูกสร้าง",
        phone: "0833333333",
        linkCustomer: true,
      }),
    isCode("invalid_input"),
  );
  const before = await container.customerRepository.listByShop(shop.id);
  assert.equal(before.length, 0);

  // Valid booking links/creates the customer.
  const b = await book(shop.id, r1.id, at(60), 60, {
    name: "ลูกค้าสมาชิก",
    phone: "0844444444",
    linkCustomer: true,
  });
  assert.ok(b.customerId);
  const customer = await container.customerRepository.findById(
    shop.id,
    b.customerId!,
  );
  assert.equal(customer?.phone, "0844444444");
  assert.equal(customer?.displayName, "ลูกค้าสมาชิก");

  // Another shop cannot reference that customerId.
  const other = await rentalShop("booking-customer-b");
  const otherRes = await createResource(other.shop.id);
  await assert.rejects(
    () =>
      book(other.shop.id, otherRes.id, at(60), 60, {
        customerId: b.customerId,
      }),
    isCode("not_found"),
  );
});
