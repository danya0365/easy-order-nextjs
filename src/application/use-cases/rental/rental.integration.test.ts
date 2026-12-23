import { before, test } from "node:test";
import assert from "node:assert/strict";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { UpdateRentalModuleSettingsUseCase } from "./UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "./CreateRentalResourceUseCase";
import { UpdateRentalResourceUseCase } from "./UpdateRentalResourceUseCase";
import { StartRentalSessionUseCase } from "./StartRentalSessionUseCase";
import { ExtendRentalSessionUseCase } from "./ExtendRentalSessionUseCase";
import { StopRentalSessionUseCase } from "./StopRentalSessionUseCase";
import { CancelRentalSessionUseCase } from "./CancelRentalSessionUseCase";
import { SettleRentalSessionUseCase } from "./SettleRentalSessionUseCase";
import {
  ListRentalBoardUseCase,
  ListRentalResourcesUseCase,
} from "./ListRentalBoardUseCase";
import { RentalServiceError } from "./rental-errors";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import type { Shop } from "@/src/domain/entities";

before(async () => {
  await migrateTestDb();
});

const T0 = new Date("2026-12-22T10:00:00.000Z");
function at(minutes: number): Date {
  return new Date(T0.getTime() + minutes * 60_000);
}

async function rentalShop(
  slug: string,
  opts: { promptpayTarget?: string } = {},
): Promise<{ shop: Shop; ownerId: string }> {
  const seeded = await seedShop(slug);
  if (opts.promptpayTarget) {
    await container.shopRepository.updateSettings(seeded.shop.id, {
      promptpayTarget: opts.promptpayTarget,
    });
  }
  await new UpdateRentalModuleSettingsUseCase(
    container.shopRepository,
  ).execute(seeded.shop.id, { rentalEnabled: true });
  const shop = await container.shopRepository.findById(seeded.shop.id);
  return { shop: shop!, ownerId: seeded.ownerId };
}

function createResource(shopId: string, extra: Partial<{
  name: string;
  hourlyRateSatang: number;
  overtimeRateSatang: number | null;
  billingUnitMinutes: number;
  minimumMinutes: number;
  graceMinutes: number;
}> = {}) {
  return new CreateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId,
    name: extra.name ?? "PS5 เครื่อง 1",
    hourlyRateSatang: extra.hourlyRateSatang ?? 10_000,
    overtimeRateSatang: extra.overtimeRateSatang ?? null,
    billingUnitMinutes: extra.billingUnitMinutes ?? 60,
    minimumMinutes: extra.minimumMinutes ?? 60,
    graceMinutes: extra.graceMinutes ?? 0,
  });
}

function start(shopId: string, resourceId: string, extra: Partial<{
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  plannedEndAt: string | null;
  now: Date;
}> = {}) {
  return new StartRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.customerRepository,
  ).execute({
    shopId,
    resourceId,
    customerId: extra.customerId ?? null,
    customerName: extra.customerName ?? null,
    customerPhone: extra.customerPhone ?? null,
    plannedEndAt: extra.plannedEndAt ?? null,
    now: extra.now ?? T0,
  });
}

function stop(shopId: string, sessionId: string, now: Date) {
  return new StopRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId, sessionId, now });
}

function settle(
  shopId: string,
  sessionId: string,
  paymentMethod: "cash" | "promptpay_qr" | "tab" = "cash",
) {
  return new SettleRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.orderRepository,
    container.customerCreditRepository,
  ).execute({ shopId, sessionId, paymentMethod });
}

test("module gate: rental is off until admin allows and shop enables", async () => {
  const { shop } = await seedShop("rental-gate");
  assert.equal(isRentalEffective(shop), false);
  assert.equal(shop.rentalAllowedByAdmin, true);
  assert.equal(shop.rentalEnabled, false);

  await assert.rejects(
    () => createResource(shop.id),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "rental_disabled",
  );

  await new UpdateRentalModuleSettingsUseCase(
    container.shopRepository,
  ).execute(shop.id, { rentalEnabled: true });
  const enabled = (await container.shopRepository.findById(shop.id))!;
  assert.equal(isRentalEffective(enabled), true);

  await container.shopRepository.setRentalAllowedByAdmin(shop.id, false);
  const blocked = (await container.shopRepository.findById(shop.id))!;
  assert.equal(isRentalEffective(blocked), false);
  await assert.rejects(
    () =>
      new UpdateRentalModuleSettingsUseCase(
        container.shopRepository,
      ).execute(shop.id, { rentalEnabled: true }),
    /แอดมินยังไม่อนุญาต/,
  );
});

test("resource CRUD validates rates and keeps rules normalized", async () => {
  const { shop } = await rentalShop("rental-resource");
  const r = await createResource(shop.id, {
    name: "PS5 A",
    hourlyRateSatang: 12_000,
    overtimeRateSatang: 18_000,
    billingUnitMinutes: 30,
    minimumMinutes: 60,
    graceMinutes: 5,
  });
  assert.equal(r.name, "PS5 A");
  assert.equal(r.kind, "ps5");
  assert.equal(r.hourlyRateSatang, 12_000);
  assert.equal(r.overtimeRateSatang, 18_000);
  assert.equal(r.billingUnitMinutes, 30);
  assert.equal(r.minimumMinutes, 60);
  assert.equal(r.graceMinutes, 5);
  assert.equal(r.isActive, true);

  const updated = await new UpdateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, r.id, {
    name: "PS5 A (ใหม่)",
    hourlyRateSatang: 15_000,
    overtimeRateSatang: null,
    isActive: false,
  });
  assert.equal(updated.name, "PS5 A (ใหม่)");
  assert.equal(updated.hourlyRateSatang, 15_000);
  assert.equal(updated.overtimeRateSatang, null);
  assert.equal(updated.isActive, false);

  const list = await new ListRentalResourcesUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  assert.equal(list.length, 1);
  assert.equal(list[0].isActive, false);

  await assert.rejects(
    () => createResource(shop.id, { hourlyRateSatang: -1 }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_input",
  );
  await assert.rejects(
    () => createResource(shop.id, { name: "   " }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_input",
  );
});

test("starting a session snapshots the rule and blocks a double-start", async () => {
  const { shop, ownerId } = await rentalShop("rental-start");
  const r = await createResource(shop.id, {
    hourlyRateSatang: 10_000,
    overtimeRateSatang: 15_000,
    graceMinutes: 5,
  });

  const session = await start(shop.id, r.id, {
    customerName: "สมชาย",
    customerPhone: "0812345678",
    plannedEndAt: at(60).toISOString(),
    now: T0,
  });
  assert.equal(session.status, "active");
  assert.equal(session.startedAt, T0.toISOString());
  assert.equal(session.rateSnapshotSatang, 10_000);
  assert.equal(session.overtimeRateSnapshotSatang, 15_000);
  assert.equal(session.billingUnitMinutesSnapshot, 60);
  assert.equal(session.minimumMinutesSnapshot, 60);
  assert.equal(session.graceMinutesSnapshot, 5);
  assert.equal(session.plannedEndAt, at(60).toISOString());
  assert.equal(session.performedBy, null);

  // Changing the resource rate later does not alter the in-flight snapshot.
  await new UpdateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id, r.id, { hourlyRateSatang: 99_000 });
  const still = await container.rentalRepository.findSessionById(
    shop.id,
    session.id,
  );
  assert.equal(still?.rateSnapshotSatang, 10_000);

  await assert.rejects(
    () => start(shop.id, r.id, { now: at(1) }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "resource_busy",
  );

  // Another resource can still be started in parallel.
  const r2 = await createResource(shop.id, { name: "PS5 เครื่อง 2" });
  const session2 = await start(shop.id, r2.id, { now: at(1) });
  assert.equal(session2.status, "active");

  const board = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shop.id);
  assert.equal(board.activeSessions.length, 2);
  assert.ok(board.activeSessions.some((s) => s.resourceName === r.name));
  void ownerId;

  // Invalid planned end (past / too far) is rejected.
  const r3 = await createResource(shop.id, { name: "PS5 เครื่อง 3" });
  await assert.rejects(
    () => start(shop.id, r3.id, { plannedEndAt: at(-1).toISOString(), now: T0 }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_input",
  );
  await assert.rejects(
    () =>
      start(shop.id, r3.id, {
        plannedEndAt: at(24 * 60 + 1).toISOString(),
        now: T0,
      }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_input",
  );
});

test("extend pushes the planned end later and rejects earlier times", async () => {
  const { shop } = await rentalShop("rental-extend");
  const r = await createResource(shop.id);
  const s = await start(shop.id, r.id, {
    plannedEndAt: at(60).toISOString(),
    now: T0,
  });

  const extended = await new ExtendRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    sessionId: s.id,
    plannedEndAt: at(120).toISOString(),
    now: at(10),
  });
  assert.equal(extended.plannedEndAt, at(120).toISOString());

  await assert.rejects(
    () =>
      new ExtendRentalSessionUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({
        shopId: shop.id,
        sessionId: s.id,
        plannedEndAt: at(90).toISOString(),
        now: at(10),
      }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_input",
  );

  await stop(shop.id, s.id, at(30));
  await assert.rejects(
    () =>
      new ExtendRentalSessionUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({
        shopId: shop.id,
        sessionId: s.id,
        plannedEndAt: at(180).toISOString(),
        now: at(40),
      }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "not_active",
  );
});

test("stop uses the server clock and bills blocks, minimum, grace and overtime", async () => {
  const { shop } = await rentalShop("rental-billing");

  // ฿100/hr, 60-min blocks, minimum 60, grace 5.
  const r = await createResource(shop.id, { graceMinutes: 5 });
  const s1 = await start(shop.id, r.id, { now: T0 });
  const stopped1 = await stop(shop.id, s1.id, at(65));
  assert.equal(stopped1.status, "ended");
  assert.equal(stopped1.endedAt, at(65).toISOString());
  assert.equal(stopped1.durationMinutes, 65);
  assert.equal(stopped1.chargeSatang, 10_000);

  const s2 = await start(shop.id, r.id, { now: T0 });
  const stopped2 = await stop(shop.id, s2.id, at(66));
  assert.equal(stopped2.chargeSatang, 20_000);

  // Planned 60 min, overtime rate ฿150/hr; stopped at 90 min.
  const r2 = await createResource(shop.id, {
    name: "PS5 OT",
    overtimeRateSatang: 15_000,
  });
  const s3 = await start(shop.id, r2.id, {
    plannedEndAt: at(60).toISOString(),
    now: T0,
  });
  const stopped3 = await stop(shop.id, s3.id, at(90));
  assert.equal(stopped3.chargeSatang, 25_000);

  // Stopping again is rejected (must settle instead).
  await assert.rejects(
    () => stop(shop.id, s3.id, at(100)),
    (e: unknown) => e instanceof RentalServiceError && e.code === "not_active",
  );
});

test("cancel before use leaves no charge and cannot be settled", async () => {
  const { shop } = await rentalShop("rental-cancel");
  const r = await createResource(shop.id);
  const s = await start(shop.id, r.id, { now: T0 });

  const cancelled = await new CancelRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: shop.id,
    sessionId: s.id,
    now: at(5),
  });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.chargeSatang, 0);
  assert.equal(cancelled.orderId, null);

  // Resource is free again immediately.
  const next = await start(shop.id, r.id, { now: at(6) });
  assert.equal(next.status, "active");

  await assert.rejects(
    () => settle(shop.id, s.id, "cash"),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "invalid_transition",
  );

  // Idempotent cancel of an already-cancelled session.
  const again = await new CancelRentalSessionUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, sessionId: s.id, now: at(7) });
  assert.equal(again.status, "cancelled");
});

test("settle cash creates one rental order, marks it paid/completed, and is idempotent", async () => {
  const { shop, ownerId } = await rentalShop("rental-cash");
  const r = await createResource(shop.id, { hourlyRateSatang: 12_000 });
  const s = await start(shop.id, r.id, {
    customerName: "ลูกค้า A",
    customerPhone: "0899999999",
    plannedEndAt: at(60).toISOString(),
    now: T0,
  });
  const stopped = await stop(shop.id, s.id, at(75));
  assert.equal(stopped.chargeSatang, 24_000);

  // Cannot settle while active.
  const active = await start(shop.id, (await createResource(shop.id, { name: "PS5 2" })).id, {
    now: T0,
  });
  await assert.rejects(
    () => settle(shop.id, active.id, "cash"),
    (e: unknown) => e instanceof RentalServiceError && e.code === "not_ended",
  );

  const result = await settle(shop.id, s.id, "cash");
  assert.ok(result.order);
  const order = result.order!;
  assert.equal(order.saleType, "rental");
  assert.equal(order.paymentMethod, "cash");
  assert.equal(order.paymentStatus, "paid");
  assert.equal(order.status, "completed");
  assert.equal(order.totalSatang, 24_000);
  assert.equal(order.channel, "counter");
  assert.equal(order.customerName, "ลูกค้า A");
  assert.equal(order.customerPhone, "0899999999");
  assert.equal(order.items.length, 1);
  const line = order.items[0];
  assert.equal(line.lineKind, "rental");
  assert.equal(line.refId, s.id);
  assert.equal(line.nameSnapshot, `ค่าเช่า ${r.name} (75 นาที)`);
  assert.equal(line.unitPriceSatang, 24_000);
  assert.equal(line.metadata?.resourceId, r.id);
  assert.equal(line.metadata?.minutes, 75);
  assert.equal(line.metadata?.rateSatangPerHour, 12_000);
  assert.equal(line.metadata?.startedAt, T0.toISOString());
  assert.equal(line.metadata?.endedAt, at(75).toISOString());
  assert.equal(result.session.orderId, order.id);

  // Second settle returns the same order and creates no duplicate.
  const retry = await settle(shop.id, s.id, "cash");
  assert.equal(retry.order?.id, order.id);
  assert.equal(
    await container.orderRepository.countByShop(shop.id),
    1,
    "idempotent settle creates only one order",
  );
  void ownerId;

  // Cancel after settlement is rejected.
  await assert.rejects(
    () =>
      new CancelRentalSessionUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute({ shopId: shop.id, sessionId: s.id }),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "already_settled",
  );
});

test("settle PromptPay requires a shop PromptPay target", async () => {
  const { shop } = await rentalShop("rental-qr");
  const r = await createResource(shop.id);
  const s = await start(shop.id, r.id, { now: T0 });
  await stop(shop.id, s.id, at(60));

  await assert.rejects(
    () => settle(shop.id, s.id, "promptpay_qr"),
    (e: unknown) =>
      e instanceof RentalServiceError && e.code === "promptpay_unavailable",
  );

  const withTarget = await rentalShop("rental-qr-target", {
    promptpayTarget: "0812345678",
  });
  const r2 = await createResource(withTarget.shop.id);
  const s2 = await start(withTarget.shop.id, r2.id, { now: T0 });
  await stop(withTarget.shop.id, s2.id, at(60));
  const result = await settle(withTarget.shop.id, s2.id, "promptpay_qr");
  assert.equal(result.order?.paymentMethod, "promptpay_qr");
  assert.equal(result.order?.paymentStatus, "paid");
  assert.equal(result.order?.status, "completed");
});

test("settle tab charges the customer credit ledger and leaves an open bill", async () => {
  const { shop, ownerId } = await rentalShop("rental-tab");
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0811111111",
    "ลูกค้าเครดิต",
  );
  await new OpenCreditAccountUseCase(
    container.customerRepository,
    container.customerCreditRepository,
    createMemoryStorage(),
  ).execute({
    shopId: shop.id,
    customerId: customer.id,
    creditLimitSatang: 100_000,
    dueDays: 7,
    openedBy: ownerId,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
  });

  const r = await createResource(shop.id);
  const s = await start(shop.id, r.id, {
    customerId: customer.id,
    customerName: customer.displayName,
    customerPhone: customer.phone,
    now: T0,
  });
  await stop(shop.id, s.id, at(60));

  const result = await settle(shop.id, s.id, "tab");
  assert.ok(result.order);
  assert.equal(result.order!.paymentMethod, "tab");
  assert.equal(result.order!.paymentStatus, "unpaid");
  assert.equal(result.order!.status, "completed");
  assert.equal(result.order!.dueAt !== null, true);

  const account = await container.customerCreditRepository.findAccount(
    shop.id,
    customer.id,
  );
  assert.equal(account?.outstandingSatang, 10_000);
  const entry = await container.customerCreditRepository.findEntryByKey(
    `charge:${result.order!.id}`,
  );
  assert.equal(entry?.kind, "charge");
  assert.equal(entry?.amountSatang, 10_000);

  // A walk-in session without a customer cannot use tab.
  const r2 = await createResource(shop.id, { name: "PS5 walkin" });
  const s2 = await start(shop.id, r2.id, { now: T0 });
  await stop(shop.id, s2.id, at(60));
  await assert.rejects(
    () => settle(shop.id, s2.id, "tab"),
    (e: unknown) => e instanceof RentalServiceError && e.code === "tab_denied",
  );
});

test("tenant isolation: another shop cannot see, stop, or settle a session", async () => {
  const a = await rentalShop("rental-tenant-a");
  const b = await rentalShop("rental-tenant-b");
  const ra = await createResource(a.shop.id);
  const s = await start(a.shop.id, ra.id, { now: T0 });

  assert.equal(
    await container.rentalRepository.findSessionById(b.shop.id, s.id),
    null,
  );
  await assert.rejects(
    () => stop(b.shop.id, s.id, at(60)),
    (e: unknown) => e instanceof RentalServiceError && e.code === "not_found",
  );
  await assert.rejects(
    () => settle(b.shop.id, s.id, "cash"),
    (e: unknown) => e instanceof RentalServiceError && e.code === "not_found",
  );
  await assert.rejects(
    () =>
      new UpdateRentalResourceUseCase(
        container.shopRepository,
        container.rentalRepository,
      ).execute(b.shop.id, ra.id, { name: "hijack" }),
    (e: unknown) => e instanceof RentalServiceError && e.code === "not_found",
  );
  const boardB = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(b.shop.id);
  assert.equal(boardB.activeSessions.length, 0);
});
