import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop, createMemoryStorage, TEST_PNG_BYTES } from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";
import type { StaffPermission } from "@/src/domain/types/permissions";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";

// --- Mock the Next request-context modules the actions import. ----------
let sessionToken: string | null = null;
const cookieStore = {
  get: (name: string) => {
    if (name === "es_session" && sessionToken) return { value: sessionToken };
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

type CreditActions = typeof import("./credit-tab-actions");
type ShopActions = typeof import("./shop-actions");
let creditActions: CreditActions;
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

async function setupCreditBill(slug: string, priceSatang = 12_000) {
  const { shop, ownerId } = await seedShop(slug);
  const cat = await new CreateMenuCategoryUseCase(
    container.menuCategoryRepository,
  ).execute(shop.id, "อาหาร");
  const item = await new CreateMenuItemUseCase(
    container.menuItemRepository,
    container.menuCategoryRepository,
  ).execute({
    shopId: shop.id,
    categoryId: cat.id,
    name: "ข้าวผัด",
    priceSatang,
  });
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0812345678",
    "สมชาย",
  );
  await new OpenCreditAccountUseCase(
    container.customerRepository,
    container.customerCreditRepository,
    createMemoryStorage(),
  ).execute({
    shopId: shop.id,
    customerId: customer.id,
    creditLimitSatang: 50_000,
    dueDays: 7,
    openedBy: ownerId,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
  });
  const order = await new PlaceOrderUseCase(
    container.orderRepository,
    container.menuItemRepository,
    container.customerRepository,
    container.shopRepository,
    container.menuOptionRepository,
    container.platformSettingsRepository,
    container.customerCreditRepository,
  ).execute({
    shopId: shop.id,
    paymentMethod: "tab",
    customerPhone: customer.phone,
    customerName: customer.displayName ?? "สมชาย",
    performedBy: ownerId,
    channel: "counter",
    cart: [{ menuItemId: item.id, quantity: 1 }],
  });
  return { shop, ownerId, customer, item, order };
}

function settleForm(
  customerId: string,
  amountBaht: string,
  method = "cash",
  note = "",
): FormData {
  const fd = new FormData();
  fd.set("customerId", customerId);
  fd.set("amountBaht", amountBaht);
  fd.set("method", method);
  if (note) fd.set("note", note);
  return fd;
}

async function creditAudit(shopId: string) {
  return (await container.auditLogRepository.pageByShop(shopId, { limit: 100 }))
    .items.filter((a) => a.action === "credit_payment_received");
}

before(async () => {
  await migrateTestDb();
  creditActions = await import("./credit-tab-actions");
  shopActions = await import("./shop-actions");
});

beforeEach(() => {
  sessionToken = null;
  global.fetch = (async () => new Response("", { status: 200 })) as typeof fetch;
});

test("settleTabPaymentAction: owner grants credit_collect; staff can take partial + full payment (audited as staff)", async () => {
  const { shop, ownerId, customer, order } = await setupCreditBill(
    "credit-act-staff",
  );
  const staff = await seedStaff(shop.id, "collector@staff.test", []);

  // Owner grants the dedicated collection permission to the staff account.
  await loginAs(ownerId);
  const granted = await shopActions.updateStaffPermissionsAction(staff.id, [
    "credit_collect",
  ]);
  assert.ok(granted.ok, granted.error);
  assert.deepEqual(
    (await container.userRepository.findById(staff.id))?.permissions,
    ["credit_collect"],
  );

  // Staff collects a partial amount: bill stays unpaid with the remainder.
  await loginAs(staff.id);
  const partial = await creditActions.settleTabPaymentAction(
    settleForm(customer.id, "50", "cash", "รับบางส่วน"),
  );
  assert.ok(partial.ok, partial.error);
  assert.equal(
    (await container.customerCreditRepository.findAccount(shop.id, customer.id))
      ?.outstandingSatang,
    7_000,
  );
  assert.equal(
    (await container.orderRepository.findById(shop.id, order.id))?.paymentStatus,
    "unpaid",
  );
  let payments = await container.customerCreditRepository.listPayments(
    shop.id,
    customer.id,
    10,
  );
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amountSatang, 5_000);
  assert.equal(payments[0].performedBy, staff.id);

  // Staff collects the rest by transfer: bill closes and a receipt is issued.
  const rest = await creditActions.settleTabPaymentAction(
    settleForm(customer.id, "70", "transfer", "ปิดยอด"),
  );
  assert.ok(rest.ok, rest.error);
  assert.ok(rest.receiptNo, "receipt number returned");
  assert.equal(
    (await container.customerCreditRepository.findAccount(shop.id, customer.id))
      ?.outstandingSatang,
    0,
  );
  assert.equal(
    (await container.orderRepository.findById(shop.id, order.id))?.paymentStatus,
    "paid",
  );
  payments = await container.customerCreditRepository.listPayments(
    shop.id,
    customer.id,
    10,
  );
  assert.equal(payments.length, 2);

  const audit = await creditAudit(shop.id);
  assert.equal(audit.length, 2);
  for (const row of audit) {
    assert.equal(row.actorUserId, staff.id);
    assert.equal(row.actorRole, "branch_staff");
    assert.equal(row.targetType, "customer");
    assert.equal(row.targetId, customer.id);
  }
  const amounts = audit
    .map((row) =>
      row.metadata
        ? (JSON.parse(row.metadata) as { amountSatang?: number }).amountSatang
        : undefined,
    )
    .sort((x, y) => (x ?? 0) - (y ?? 0));
  assert.deepEqual(amounts, [5_000, 7_000]);
});

test("settleTabPaymentAction: staff without credit_collect is rejected (no payment)", async () => {
  const { shop, customer, order } = await setupCreditBill(
    "credit-act-no-perm",
  );
  const staff = await seedStaff(shop.id, "sellonly@staff.test", ["pos_sell"]);
  await loginAs(staff.id);

  const res = await creditActions.settleTabPaymentAction(
    settleForm(customer.id, "50"),
  );
  assert.ok(res.error, "staff without credit_collect must be rejected");
  assert.ok(!res.ok);
  assert.equal(
    await container.customerCreditRepository.listPayments(shop.id, customer.id, 10)
      .then((rows) => rows.length),
    0,
  );
  assert.equal(
    (await container.orderRepository.findById(shop.id, order.id))?.paymentStatus,
    "unpaid",
  );
  assert.equal((await creditAudit(shop.id)).length, 0);
});

test("settleTabPaymentAction: tenant-scoped; staff cannot settle another shop's customer; overpay/zero rejected", async () => {
  const a = await setupCreditBill("credit-act-tenant-a");
  const b = await setupCreditBill("credit-act-tenant-b");
  const staffA = await seedStaff(a.shop.id, "collector-a@staff.test", [
    "credit_collect",
  ]);
  await loginAs(staffA.id);

  const cross = await creditActions.settleTabPaymentAction(
    settleForm(b.customer.id, "50"),
  );
  assert.ok(cross.error, "cross-shop customer must be rejected");
  assert.equal(
    (
      await container.customerCreditRepository.listPayments(
        b.shop.id,
        b.customer.id,
        10,
      )
    ).length,
    0,
  );

  const over = await creditActions.settleTabPaymentAction(
    settleForm(a.customer.id, "200"),
  );
  assert.equal(over.error, "ยอดรับเงินเกินยอดค้างชำระ");
  const zero = await creditActions.settleTabPaymentAction(
    settleForm(a.customer.id, "0"),
  );
  assert.equal(zero.error, "จำนวนเงินที่รับต้องมากกว่า 0");
  assert.equal(
    (
      await container.customerCreditRepository.listPayments(
        a.shop.id,
        a.customer.id,
        10,
      )
    ).length,
    0,
  );
  assert.equal(
    (
      await container.customerCreditRepository.findAccount(
        a.shop.id,
        a.customer.id,
      )
    )?.outstandingSatang,
    12_000,
  );
});

test("settleTabPaymentAction: owner remains implicitly allowed", async () => {
  const { shop, ownerId, customer } = await setupCreditBill("credit-act-owner");
  await loginAs(ownerId);
  const res = await creditActions.settleTabPaymentAction(
    settleForm(customer.id, "20", "promptpay_qr"),
  );
  assert.ok(res.ok, res.error);
  assert.equal(
    (await container.customerCreditRepository.findAccount(shop.id, customer.id))
      ?.outstandingSatang,
    10_000,
  );
  const audit = await creditAudit(shop.id);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actorUserId, ownerId);
  assert.equal(audit[0].actorRole, "shop_owner");
});
