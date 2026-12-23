import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { UpdateRentalModuleSettingsUseCase } from "@/src/application/use-cases/rental/UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "@/src/application/use-cases/rental/CreateRentalResourceUseCase";
import { ListRentalBoardUseCase } from "@/src/application/use-cases/rental/ListRentalBoardUseCase";
import type { StaffPermission } from "@/src/domain/types/permissions";

// --- Mock the Next request-context modules the rental actions import. --------
let sessionToken: string | null = null;
const cookieStore = {
  get: (name: string) =>
    name === "es_session" && sessionToken ? { value: sessionToken } : undefined,
  set: () => {},
  delete: () => {},
};
const headerStore = new Map<string, string>([["x-forwarded-for", "203.0.113.9"]]);

mock.module("next/headers", {
  namedExports: {
    cookies: async () => cookieStore,
    headers: async () => headerStore,
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: () => {
      throw new Error("REDIRECT");
    },
  },
});
mock.module("next-intl/server", {
  namedExports: { getTranslations: async () => (key: string) => key },
});
ensurePathAliases();

type RentalActions = typeof import("./rental-actions");
let actions: RentalActions;

async function loginAs(userId: string): Promise<void> {
  const s = await container.sessionRepository.create({
    userId,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    userAgent: "test",
    ip: "203.0.113.9",
  });
  sessionToken = s.id;
}

async function seedStaff(
  shopId: string,
  email: string,
  permissions: StaffPermission[],
): Promise<{ id: string }> {
  const branch = (await container.branchRepository.listByShop(shopId))[0];
  return container.userRepository.create({
    email,
    passwordHash: "x",
    role: "branch_staff",
    shopId,
    branchId: branch.id,
    permissions,
  });
}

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
    billingUnitMinutes: 60,
    graceMinutes: 0,
  });
  return { shop, ownerId, resource };
}

async function auditItems(shopId: string) {
  return (await container.auditLogRepository.pageByShop(shopId, { limit: 100 }))
    .items;
}

async function seedBookedBooking(
  shopId: string,
  resourceId: string,
  startsOffsetMs = 0,
) {
  const now = new Date();
  const starts = new Date(now.getTime() + startsOffsetMs);
  return container.rentalRepository.createBooking({
    shopId,
    resourceId,
    customerName: "ลูกค้าจองล่วงหน้า",
    customerPhone: "0812345678",
    startsAt: starts.toISOString(),
    endsAt: new Date(starts.getTime() + 60 * 60_000).toISOString(),
    durationMinutes: 60,
    status: "booked",
    now,
  });
}

before(async () => {
  await migrateTestDb();
  actions = await import("./rental-actions");
});

beforeEach(() => {
  sessionToken = null;
  global.fetch = (async () => new Response("", { status: 200 })) as typeof fetch;
});

test("rental actions: branch_staff with rental_manage can run the full session flow", async () => {
  const { shop, resource } = await setup("rental-act-staff");
  const staff = await seedStaff(shop.id, "rental@staff.test", [
    "rental_manage",
  ]);
  await loginAs(staff.id);

  const started = await actions.startRentalSessionAction({
    resourceId: resource.id,
    customerName: "ลูกค้าขาจร",
  });
  assert.equal(started.error, undefined, started.error);
  assert.ok(started.sessionId);
  const sessionId = started.sessionId!;

  const extended = await actions.extendRentalSessionAction({
    sessionId,
    plannedEndAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
  });
  assert.equal(extended.error, undefined, extended.error);

  const stopped = await actions.stopRentalSessionAction(sessionId);
  assert.equal(stopped.error, undefined, stopped.error);
  assert.equal(typeof stopped.chargeSatang, "number");

  const settled = await actions.settleRentalSessionAction({
    sessionId,
    paymentMethod: "cash",
  });
  assert.equal(settled.error, undefined, settled.error);
  assert.ok(settled.orderId);

  const audit = await auditItems(shop.id);
  const startedRow = audit.find(
    (a) => a.action === AUDIT_ACTIONS.rentalSessionStarted,
  );
  assert.equal(startedRow?.actorUserId, staff.id);
  assert.equal(startedRow?.actorRole, "branch_staff");
  const settledRow = audit.find(
    (a) => a.action === AUDIT_ACTIONS.rentalSessionSettled,
  );
  assert.equal(settledRow?.actorUserId, staff.id);
  assert.equal(settledRow?.actorRole, "branch_staff");

  // Managing machine settings stays owner-only even with rental_manage.
  const rename = await actions.updateRentalResourceAction(resource.id, {
    name: "เปลี่ยนชื่อ",
  });
  assert.ok(rename.error, "staff must not edit rental resources");
});

test("rental actions: branch_staff without rental_manage is rejected", async () => {
  const { shop, resource } = await setup("rental-act-no-perm");
  const staff = await seedStaff(shop.id, "sellonly@staff.test", ["pos_sell"]);
  await loginAs(staff.id);

  const res = await actions.startRentalSessionAction({
    resourceId: resource.id,
  });
  assert.ok(res.error);
  assert.equal(res.sessionId, undefined);
  const board = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  assert.equal(board.activeSessions.length, 0);
});

test("rental actions: shop_owner can still start and cancel a session", async () => {
  const { shop, ownerId, resource } = await setup("rental-act-owner");
  await loginAs(ownerId);

  const started = await actions.startRentalSessionAction({
    resourceId: resource.id,
  });
  assert.equal(started.error, undefined, started.error);
  assert.ok(started.sessionId);

  const cancelled = await actions.cancelRentalSessionAction(started.sessionId!);
  assert.equal(cancelled.error, undefined, cancelled.error);
  const audit = await auditItems(shop.id);
  assert.ok(
    audit.some(
      (a) =>
        a.action === AUDIT_ACTIONS.rentalSessionCancelled &&
        a.actorUserId === ownerId,
    ),
  );
});

test("rental actions: attendant board lists today's bookings and staff can check in", async () => {
  const { shop, resource } = await setup("rental-act-checkin-staff");
  const booking = await seedBookedBooking(shop.id, resource.id);

  const boardBefore = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  assert.equal(boardBefore.todayBookings.length, 1);
  assert.equal(boardBefore.todayBookings[0].id, booking.id);
  assert.equal(boardBefore.todayBookings[0].resourceName, resource.name);

  const staff = await seedStaff(shop.id, "checkin@staff.test", [
    "rental_manage",
  ]);
  await loginAs(staff.id);

  const res = await actions.checkInRentalBookingAction(booking.id);
  assert.equal(res.error, undefined, res.error);
  assert.ok(res.sessionId);

  const linked = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(linked?.status, "seated");
  assert.equal(linked?.sessionId, res.sessionId);

  const boardAfter = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  const live = boardAfter.activeSessions.find((s) => s.id === res.sessionId);
  assert.ok(live, "check-in must start an active session");
  assert.equal(live?.customerName, "ลูกค้าจองล่วงหน้า");
  assert.equal(live?.customerPhone, "0812345678");

  const audit = await auditItems(shop.id);
  const checkedIn = audit.find(
    (a) => a.action === AUDIT_ACTIONS.rentalBookingCheckedIn,
  );
  assert.equal(checkedIn?.actorUserId, staff.id);
  assert.equal(checkedIn?.actorRole, "branch_staff");
});

test("rental actions: branch_staff without rental_manage cannot check in a booking", async () => {
  const { shop, resource } = await setup("rental-act-checkin-noperm");
  const booking = await seedBookedBooking(shop.id, resource.id);
  const staff = await seedStaff(shop.id, "sellonly-checkin@staff.test", [
    "pos_sell",
  ]);
  await loginAs(staff.id);

  const res = await actions.checkInRentalBookingAction(booking.id);
  assert.ok(res.error);
  assert.equal(res.sessionId, undefined);
  const still = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(still?.status, "booked");
  assert.equal(still?.sessionId, null);
});

test("rental actions: shop_owner can still check in a booking", async () => {
  const { shop, ownerId, resource } = await setup("rental-act-checkin-owner");
  const booking = await seedBookedBooking(shop.id, resource.id);
  await loginAs(ownerId);

  const res = await actions.checkInRentalBookingAction(booking.id);
  assert.equal(res.error, undefined, res.error);
  assert.ok(res.sessionId);
});

test("rental actions: staff with rental_manage can mark no-show and reuse the machine", async () => {
  const { shop, resource } = await setup("rental-act-noshow-staff");
  const booking = await seedBookedBooking(shop.id, resource.id);
  const staff = await seedStaff(shop.id, "noshow@staff.test", [
    "rental_manage",
  ]);
  await loginAs(staff.id);

  const res = await actions.markRentalBookingNoShowAction(booking.id);
  assert.equal(res.error, undefined, res.error);

  const after = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(after?.status, "no_show");

  const board = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  assert.equal(board.todayBookings.length, 0);

  const walkIn = await actions.startRentalSessionAction({
    resourceId: resource.id,
    customerName: "ลูกค้าคนอื่น",
  });
  assert.equal(walkIn.error, undefined, walkIn.error);
  assert.ok(walkIn.sessionId);

  const audit = await auditItems(shop.id);
  const row = audit.find((a) => a.action === AUDIT_ACTIONS.rentalBookingNoShow);
  assert.equal(row?.actorUserId, staff.id);
  assert.equal(row?.actorRole, "branch_staff");
});

test("rental actions: staff cannot mark a no-show before the booking starts", async () => {
  const { shop, resource } = await setup("rental-act-noshow-future");
  const booking = await seedBookedBooking(shop.id, resource.id, 2 * 60 * 60_000);
  const staff = await seedStaff(shop.id, "noshow-future@staff.test", [
    "rental_manage",
  ]);
  await loginAs(staff.id);

  const res = await actions.markRentalBookingNoShowAction(booking.id);
  assert.ok(res.error);
  const still = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(still?.status, "booked");
});

test("rental actions: branch_staff without rental_manage cannot mark a no-show", async () => {
  const { shop, resource } = await setup("rental-act-noshow-noperm");
  const booking = await seedBookedBooking(shop.id, resource.id);
  const staff = await seedStaff(shop.id, "sellonly-noshow@staff.test", [
    "pos_sell",
  ]);
  await loginAs(staff.id);

  const res = await actions.markRentalBookingNoShowAction(booking.id);
  assert.ok(res.error);
  const still = await container.rentalRepository.findBookingById(
    shop.id,
    booking.id,
  );
  assert.equal(still?.status, "booked");
});
