import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";
import type { StaffPermission } from "@/src/domain/types/permissions";
import { ManageMenuOptionsUseCase } from "@/src/application/use-cases/menu/MenuOptionUseCases";

// --- Mock the Next request-context modules the POS/shift actions import. ----
let sessionToken: string | null = null;
let impersonationRaw: string | null = null;
const cookieStore = {
  get: (name: string) => {
    if (name === "es_session" && sessionToken) return { value: sessionToken };
    if (name === "es_impersonate" && impersonationRaw) {
      return { value: impersonationRaw };
    }
    return undefined;
  },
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
  namedExports: {
    getTranslations: async () => (key: string) => key,
  },
});
ensurePathAliases();

type PosActions = typeof import("./pos-actions");
type ShiftActions = typeof import("./shift-actions");
type ShopActions = typeof import("./shop-actions");
let posActions: PosActions;
let shiftActions: ShiftActions;
let shopActions: ShopActions;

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

async function menuItem(shopId: string, priceSatang = 5000) {
  const cat = await container.menuCategoryRepository.create({
    shopId,
    name: "หมวด",
  });
  return container.menuItemRepository.create({
    shopId,
    categoryId: cat.id,
    name: "ชาเย็น",
    priceSatang,
  });
}

async function auditItems(shopId: string) {
  return (await container.auditLogRepository.pageByShop(shopId, { limit: 100 }))
    .items;
}

before(async () => {
  await migrateTestDb();
  posActions = await import("./pos-actions");
  shiftActions = await import("./shift-actions");
  shopActions = await import("./shop-actions");
});

beforeEach(() => {
  sessionToken = null;
  impersonationRaw = null;
  global.fetch = (async () => new Response("", { status: 200 })) as typeof fetch;
});

test("posCheckoutAction: branch_staff with pos_sell can sell; audit attributes the staff", async () => {
  const { shop } = await seedShop("pos-act-staff-sell");
  const item = await menuItem(shop.id, 5000);
  const staff = await seedStaff(shop.id, "sell@staff.test", ["pos_sell"]);
  await loginAs(staff.id);

  const res = await posActions.posCheckoutAction({
    cart: [{ menuItemId: item.id, quantity: 2 }],
    paymentMethod: "cash",
  });

  assert.ok(res.ok, res.error);
  const order = await container.orderRepository.findById(shop.id, res.orderId!);
  assert.equal(order?.totalSatang, 10_000);
  assert.equal(order?.performedBy, staff.id);

  const audit = await auditItems(shop.id);
  const row = audit.find((a) => a.action === "pos_checkout");
  assert.ok(row, "pos_checkout audit row written");
  assert.equal(row.actorUserId, staff.id);
  assert.equal(row.actorRole, "branch_staff");
});

test("posCheckoutAction: branch_staff without pos_sell is rejected (no order)", async () => {
  const { shop } = await seedShop("pos-act-staff-nosell");
  const item = await menuItem(shop.id);
  const staff = await seedStaff(shop.id, "noperm@staff.test", []);
  await loginAs(staff.id);

  const res = await posActions.posCheckoutAction({
    cart: [{ menuItemId: item.id, quantity: 1 }],
    paymentMethod: "cash",
  });

  assert.ok(res.error, "must be rejected");
  assert.ok(!res.ok);
  assert.equal(
    (await container.orderRepository.listActiveByShop(shop.id)).length,
    0,
  );
});

test("posCheckoutAction: staff cannot sell another shop's menu item", async () => {
  const a = await seedShop("pos-act-staff-cross-a");
  const b = await seedShop("pos-act-staff-cross-b");
  const itemB = await menuItem(b.shop.id);
  const staffA = await seedStaff(a.shop.id, "cross@staff.test", ["pos_sell"]);
  await loginAs(staffA.id);

  const res = await posActions.posCheckoutAction({
    cart: [{ menuItemId: itemB.id, quantity: 1 }],
    paymentMethod: "cash",
  });

  assert.ok(res.error, "cross-shop item must be rejected");
  assert.equal(
    (await container.orderRepository.listActiveByShop(a.shop.id)).length,
    0,
  );
});

test("posCheckoutAction: sends optionChoiceIds and charges DB deltas; missing required choice rejected", async () => {
  const { shop, ownerId } = await seedShop("pos-act-options");
  await container.platformSettingsRepository.update({ menuOptionsEnabled: true });
  await container.shopRepository.setMenuOptionsAllowedByAdmin(shop.id, true);
  try {
    const item = await menuItem(shop.id, 4000);
    const manage = new ManageMenuOptionsUseCase(
      container.menuOptionRepository,
      container.menuItemRepository,
      container.shopRepository,
      container.platformSettingsRepository,
    );
    const sweet = await manage.createGroup(shop.id, item.id, {
      name: "ความหวาน",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
    });
    const less = await manage.addChoice(shop.id, sweet.id, {
      name: "หวานน้อย",
      priceDeltaSatang: 0,
    });
    const top = await manage.createGroup(shop.id, item.id, {
      name: "ท็อปปิ้ง",
      isRequired: false,
      minSelect: 0,
      maxSelect: 2,
    });
    const pearl = await manage.addChoice(shop.id, top.id, {
      name: "ไข่มุก",
      priceDeltaSatang: 1000,
    });

    await loginAs(ownerId);
    const missing = await posActions.posCheckoutAction({
      cart: [{ menuItemId: item.id, quantity: 1 }],
      paymentMethod: "cash",
    });
    assert.ok(missing.error, "required option missing must be rejected");

    const res = await posActions.posCheckoutAction({
      cart: [
        {
          menuItemId: item.id,
          quantity: 2,
          optionChoiceIds: [less.id, pearl.id],
        },
      ],
      paymentMethod: "cash",
    });
    assert.ok(res.ok, res.error);
    const order = await container.orderRepository.findById(
      shop.id,
      res.orderId!,
    );
    assert.equal(order?.totalSatang, 10_000);
    assert.deepEqual(
      order?.items[0].options.map((o) => o.choice),
      ["หวานน้อย", "ไข่มุก"],
    );
  } finally {
    await container.platformSettingsRepository.update({
      menuOptionsEnabled: false,
    });
  }
});

test("refundOrderAction: requires pos_refund (staff with pos_sell alone is rejected)", async () => {
  const { shop, ownerId } = await seedShop("pos-act-refund");
  const item = await menuItem(shop.id, 15_000);
  await loginAs(ownerId);
  const sold = await posActions.posCheckoutAction({
    cart: [{ menuItemId: item.id, quantity: 1 }],
    paymentMethod: "cash",
  });
  assert.ok(sold.ok && sold.orderId, sold.error);

  const sellOnly = await seedStaff(shop.id, "sellonly@staff.test", ["pos_sell"]);
  await loginAs(sellOnly.id);
  const denied = await posActions.refundOrderAction({
    orderId: sold.orderId!,
    amountSatang: 5_000,
    reason: "ลูกค้าเปลี่ยนใจ",
  });
  assert.ok(denied.error, "staff without pos_refund must be rejected");
  assert.equal(
    await container.orderPaymentRepository.sumRefundsByOrder(
      shop.id,
      sold.orderId!,
    ),
    0,
  );

  const cashier = await seedStaff(shop.id, "refunder@staff.test", ["pos_refund"]);
  await loginAs(cashier.id);
  const allowed = await posActions.refundOrderAction({
    orderId: sold.orderId!,
    amountSatang: 5_000,
    reason: "ลูกค้าเปลี่ยนใจ",
    method: "cash",
  });
  assert.ok(allowed.ok, allowed.error);
  assert.equal(allowed.refundedTotalSatang, 5_000);

  const audit = await auditItems(shop.id);
  const row = audit.find((a) => a.action === "pos_refunded");
  assert.ok(row, "pos_refunded audit row written");
  assert.equal(row.actorUserId, cashier.id);
  assert.equal(row.actorRole, "branch_staff");
});

test("shift actions: require pos_shift; staff with it can open and close a shift", async () => {
  const { shop } = await seedShop("pos-act-shift");
  const noPerm = await seedStaff(shop.id, "noshift@staff.test", ["pos_sell"]);
  await loginAs(noPerm.id);
  const denied = await shiftActions.openShiftAction({
    openingFloatSatang: 10_000,
  });
  assert.ok(denied.error, "staff without pos_shift must be rejected");
  assert.equal(
    await container.posShiftRepository.findOpenByShop(shop.id),
    null,
  );

  const cashier = await seedStaff(shop.id, "shift@staff.test", ["pos_shift"]);
  await loginAs(cashier.id);
  const opened = await shiftActions.openShiftAction({
    openingFloatSatang: 10_000,
  });
  assert.ok(opened.ok, opened.error);
  const openShift = await container.posShiftRepository.findOpenByShop(shop.id);
  assert.equal(openShift?.openedBy, cashier.id);

  const closed = await shiftActions.closeShiftAction({
    countedCashSatang: 10_000,
  });
  assert.ok(closed.ok, closed.error);
  assert.equal(closed.varianceSatang, 0);

  const audit = await auditItems(shop.id);
  assert.equal(
    audit.find((a) => a.action === "shift_opened")?.actorUserId,
    cashier.id,
  );
  assert.equal(
    audit.find((a) => a.action === "shift_closed")?.actorUserId,
    cashier.id,
  );
});

test("shift actions: owner is implicitly allowed (no permission rows needed)", async () => {
  const { shop, ownerId } = await seedShop("pos-act-shift-owner");
  await loginAs(ownerId);
  const opened = await shiftActions.openShiftAction({
    openingFloatSatang: 0,
  });
  assert.ok(opened.ok, opened.error);
  const closed = await shiftActions.closeShiftAction({
    countedCashSatang: 0,
  });
  assert.ok(closed.ok, closed.error);
  const audit = await auditItems(shop.id);
  assert.equal(
    audit.find((a) => a.action === "shift_opened")?.actorUserId,
    ownerId,
  );
});

test("shift open: rate limit blocks abuse and writes a velocity audit alert", async () => {
  const { shop } = await seedShop("pos-act-shift-rl");
  const staff = await seedStaff(shop.id, "rl@staff.test", ["pos_shift"]);
  await loginAs(staff.id);

  // Fill the 30/hour fixed window for this actor before calling the action.
  const key = `shift_open:${shop.id}:${staff.id}`;
  for (let i = 0; i < 30; i++) {
    await container.rateLimitRepository.hit(key, 30, 60 * 60_000);
  }
  const res = await shiftActions.openShiftAction({
    openingFloatSatang: 0,
  });
  assert.equal(res.error, "errors.rate_limited");
  assert.equal(
    await container.posShiftRepository.findOpenByShop(shop.id),
    null,
  );
  const audit = await auditItems(shop.id);
  assert.ok(
    audit.some((a) => a.action === "abuse_velocity_tripped"),
    "velocity breach audit written",
  );
});

test("impersonating platform_admin can run POS and audit attributes the admin", async () => {
  const { shop } = await seedShop("pos-act-impersonate");
  const item = await menuItem(shop.id, 7000);
  const admin = await container.userRepository.create({
    email: "admin-pos@test.local",
    passwordHash: "x",
    role: "platform_admin",
    shopId: null,
    branchId: null,
    permissions: [],
  });
  await loginAs(admin.id);
  impersonationRaw = JSON.stringify({
    shopId: shop.id,
    by: admin.id,
    exp: Date.now() + 30 * 60_000,
  });

  const res = await posActions.posCheckoutAction({
    cart: [{ menuItemId: item.id, quantity: 1 }],
    paymentMethod: "cash",
  });
  assert.ok(res.ok, res.error);
  const order = await container.orderRepository.findById(shop.id, res.orderId!);
  assert.equal(order?.performedBy, admin.id);

  const audit = await auditItems(shop.id);
  const row = audit.find((a) => a.action === "pos_checkout");
  assert.equal(row?.actorUserId, admin.id);
  assert.equal(row?.actorRole, "platform_admin");
});

test("updateStaffPermissionsAction: owner grants/revokes permissions, audited, tenant-scoped", async () => {
  const a = await seedShop("pos-act-perm-a");
  const b = await seedShop("pos-act-perm-b");
  const staff = await seedStaff(a.shop.id, "perm@staff.test", []);
  const item = await menuItem(a.shop.id, 4000);

  // Owner of shop B cannot touch shop A's staff.
  await loginAs(b.ownerId);
  const cross = await shopActions.updateStaffPermissionsAction(staff.id, [
    "pos_sell",
  ]);
  assert.ok(cross.error, "cross-shop permission update must be rejected");
  assert.deepEqual(
    (await container.userRepository.findById(staff.id))?.permissions,
    [],
  );

  await loginAs(a.ownerId);
  const updated = await shopActions.updateStaffPermissionsAction(staff.id, [
    "pos_sell",
    "pos_refund",
  ]);
  assert.ok(updated.ok, updated.error);
  assert.deepEqual(
    (await container.userRepository.findById(staff.id))?.permissions,
    ["pos_sell", "pos_refund"],
  );

  const invalid = await shopActions.updateStaffPermissionsAction(staff.id, [
    "root",
  ]);
  assert.ok(invalid.error, "unknown permission must be rejected");
  assert.deepEqual(
    (await container.userRepository.findById(staff.id))?.permissions,
    ["pos_sell", "pos_refund"],
  );

  const audit = await auditItems(a.shop.id);
  const row = audit.find((x) => x.action === "staff_permissions_updated");
  assert.ok(row, "staff_permissions_updated audit row written");
  assert.equal(row.actorUserId, a.ownerId);
  assert.equal(row.targetId, staff.id);

  // The newly granted permission takes effect for the staff member.
  await loginAs(staff.id);
  const sold = await posActions.posCheckoutAction({
    cart: [{ menuItemId: item.id, quantity: 1 }],
    paymentMethod: "cash",
  });
  assert.ok(sold.ok, sold.error);
});

test("recordPosPaymentAction: free-form partial payment, overpay/zero rejected, remainder closes bill", async () => {
  const { shop, ownerId } = await seedShop("pos-act-partial");
  const item = await menuItem(shop.id, 15_000);
  const order = await container.orderRepository.create({
    shopId: shop.id,
    paymentMethod: "cash",
    channel: "counter",
    items: [
      {
        menuItemId: item.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: item.name,
        unitPriceSatang: 15_000,
        quantity: 1,
        bonusPointsSnapshot: 0,
        options: [],
      },
    ],
  });
  assert.equal(order.totalSatang, 15_000);
  await loginAs(ownerId);

  // Partial cash ฿50: bill stays unpaid with ฿100 remaining.
  const partial = await posActions.recordPosPaymentAction({
    orderId: order.id,
    method: "cash",
    amountSatang: 5_000,
    idempotencyKey: "partial-key-1",
  });
  assert.ok(partial.ok, partial.error);
  assert.equal(partial.fullyPaid, false);
  let stored = await container.orderRepository.findById(shop.id, order.id);
  assert.equal(stored?.paymentStatus, "unpaid");
  assert.equal(stored?.paymentMethod, "cash");
  assert.equal(
    await container.orderPaymentRepository.sumActivePaymentsByOrder(
      shop.id,
      order.id,
    ),
    5_000,
  );

  // Replaying the same idempotency key must not record a second payment.
  const replay = await posActions.recordPosPaymentAction({
    orderId: order.id,
    method: "cash",
    amountSatang: 5_000,
    idempotencyKey: "partial-key-1",
  });
  assert.ok(replay.ok, replay.error);
  assert.equal(replay.fullyPaid, false);
  assert.equal(
    await container.orderPaymentRepository.sumActivePaymentsByOrder(
      shop.id,
      order.id,
    ),
    5_000,
  );

  // Overpay and zero are rejected before touching payment rows.
  const over = await posActions.recordPosPaymentAction({
    orderId: order.id,
    method: "cash",
    amountSatang: 10_001,
  });
  assert.equal(over.error, "errors.overpay");
  const zero = await posActions.recordPosPaymentAction({
    orderId: order.id,
    method: "cash",
    amountSatang: 0,
  });
  assert.equal(zero.error, "errors.invalid_input");
  assert.equal(
    await container.orderPaymentRepository.sumActivePaymentsByOrder(
      shop.id,
      order.id,
    ),
    5_000,
  );

  // Pay the ฿100 remainder by PromptPay with a reference: mixed/paid.
  const rest = await posActions.recordPosPaymentAction({
    orderId: order.id,
    method: "promptpay_qr",
    amountSatang: 10_000,
    reference: "slip-123",
    idempotencyKey: "partial-key-2",
  });
  assert.ok(rest.ok, rest.error);
  assert.equal(rest.fullyPaid, true);
  stored = await container.orderRepository.findById(shop.id, order.id);
  assert.equal(stored?.paymentStatus, "paid");
  assert.equal(stored?.paymentMethod, "mixed");
  const payments =
    await container.orderPaymentRepository.listActivePaymentsByOrder(
      shop.id,
      order.id,
    );
  assert.equal(payments.length, 2);
  assert.equal(
    payments.reduce((s, p) => s + p.amountSatang, 0),
    15_000,
  );
  assert.ok(
    payments.some(
      (p) => p.method === "promptpay_qr" && p.reference === "slip-123",
    ),
  );

  const audit = (await auditItems(shop.id)).filter(
    (a) => a.action === "pos_payment_recorded",
  );
  assert.equal(audit.length, 3);
  assert.ok(audit.every((a) => a.actorUserId === ownerId));
  assert.ok(audit.every((a) => a.targetId === order.id));
});
