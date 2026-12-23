import { before, test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { db, schema } from "@/src/infrastructure/db/client";
import { container } from "@/src/infrastructure/di/container";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";
import { AdvanceOrderStatusUseCase } from "@/src/application/use-cases/order/AdvanceOrderStatusUseCase";
import { OpenCreditAccountUseCase } from "./CreditAccountUseCases";
import {
  SettleTabPaymentUseCase,
  VoidTabPaymentUseCase,
  WriteOffTabBillUseCase,
} from "./SettleTabPaymentUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { UpdateLoyaltyModuleSettingsUseCase } from "@/src/application/use-cases/loyalty/UpdateLoyaltyModuleSettingsUseCase";
import { UpdatePointsSettingsUseCase } from "@/src/application/use-cases/loyalty/UpdatePointsSettingsUseCase";

before(async () => {
  await migrateTestDb();
});

const shops = () => container.shopRepository;
const customers = () => container.customerRepository;
const credit = () => container.customerCreditRepository;
const orders = () => container.orderRepository;

function placeOrder(
  shopId: string,
  itemId: string,
  phone: string,
  ownerId: string,
  extra: { depositSatang?: number } = {},
) {
  return new PlaceOrderUseCase(
    orders(),
    container.menuItemRepository,
    customers(),
    shops(),
    container.menuOptionRepository,
    container.platformSettingsRepository,
    credit(),
  ).execute({
    shopId,
    paymentMethod: "tab",
    customerPhone: phone,
    customerName: "ลูกค้าประจำ",
    performedBy: ownerId,
    channel: "counter",
    depositSatang: extra.depositSatang,
    cart: [{ menuItemId: itemId, quantity: 1 }],
  });
}

function settleUseCase() {
  return new SettleTabPaymentUseCase(
    orders(),
    credit(),
    new EarnPointsFromOrderUseCase(
      shops(),
      container.loyaltyPointsSettingsRepository,
      container.loyaltyPointsBalanceRepository,
      container.loyaltyPointsTransactionRepository,
    ),
  );
}

async function setup(slug: string, priceSatang = 12000, limitSatang = 50000) {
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
  const customer = await customers().findOrCreate(
    shop.id,
    "0812345678",
    "สมชาย",
  );
  await new OpenCreditAccountUseCase(
    customers(),
    credit(),
    createMemoryStorage(),
  ).execute({
    shopId: shop.id,
    customerId: customer.id,
    creditLimitSatang: limitSatang,
    dueDays: 7,
    openedBy: ownerId,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
  });
  return { shop, ownerId, customer, item };
}

test("tab order charges the ledger, settles FIFO in two parts, earns points once", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-happy");
  await shops().setLoyaltyAllowedByAdmin(shop.id, true);
  await new UpdateLoyaltyModuleSettingsUseCase(
    shops(),
    container.loyaltyStampTypeRepository,
  ).execute(shop.id, { loyaltyEnabled: true, spendPointsEnabled: true });
  await new UpdatePointsSettingsUseCase(
    shops(),
    container.loyaltyPointsSettingsRepository,
  ).execute(shop.id, { satangPerPoint: 5000 }); // ฿50 = 1 point

  const order = await placeOrder(shop.id, item.id, customer.phone, ownerId);
  assert.equal(order.paymentMethod, "tab");
  assert.ok(order.dueAt);

  let account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.outstandingSatang, 12000);

  // Partial payment: bill stays open, no points yet.
  await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: 5000,
    method: "cash",
    performedBy: ownerId,
  });
  account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.outstandingSatang, 7000);
  assert.equal(
    (await orders().findById(shop.id, order.id))?.paymentStatus,
    "unpaid",
  );

  // Pay the rest: bill closes and points are awarded on the settled amount.
  const result = await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: 7000,
    method: "promptpay_qr",
    performedBy: ownerId,
  });
  assert.deepEqual(result.closedOrderIds, [order.id]);
  account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.outstandingSatang, 0);
  assert.equal(
    (await orders().findById(shop.id, order.id))?.paymentStatus,
    "paid",
  );
  const balance = await container.loyaltyPointsBalanceRepository.findByCustomer(
    shop.id,
    customer.id,
  );
  assert.equal(balance?.currentPoints, 2); // floor(12000 / 5000)

  // Nothing left to collect.
  await assert.rejects(
    settleUseCase().execute({
      shopId: shop.id,
      customerId: customer.id,
      amountSatang: 100,
      method: "cash",
      performedBy: ownerId,
    }),
    /ไม่มีบิลค้างชำระ/,
  );
});

test("over-limit tab is denied but cash still works", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-limit", 12000, 10000);

  await assert.rejects(
    placeOrder(shop.id, item.id, customer.phone, ownerId),
    /เกินวงเงิน/,
  );

  const cash = await new PlaceOrderUseCase(
    orders(),
    container.menuItemRepository,
    customers(),
    shops(),
    container.menuOptionRepository,
    container.platformSettingsRepository,
    credit(),
  ).execute({
    shopId: shop.id,
    paymentMethod: "cash",
    customerPhone: customer.phone,
    customerName: "ลูกค้าประจำ",
    performedBy: ownerId,
    channel: "counter",
    cart: [{ menuItemId: item.id, quantity: 1 }],
  });
  assert.equal(cash.paymentMethod, "cash");
});

test("an overdue tab blocks new tabs but cash still works", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-overdue");
  const first = await placeOrder(shop.id, item.id, customer.phone, ownerId);

  // Force the first bill past due.
  await db
    .update(schema.orders)
    .set({ dueAt: new Date(Date.now() - 86_400_000).toISOString() })
    .where(eq(schema.orders.id, first.id));

  await assert.rejects(
    placeOrder(shop.id, item.id, customer.phone, ownerId),
    /เลยกำหนดชำระ/,
  );

  const cash = await new PlaceOrderUseCase(
    orders(),
    container.menuItemRepository,
    customers(),
    shops(),
    container.menuOptionRepository,
    container.platformSettingsRepository,
    credit(),
  ).execute({
    shopId: shop.id,
    paymentMethod: "cash",
    customerPhone: customer.phone,
    customerName: "ลูกค้าประจำ",
    performedBy: ownerId,
    channel: "counter",
    cart: [{ menuItemId: item.id, quantity: 1 }],
  });
  assert.equal(cash.paymentMethod, "cash");
});

test("voiding a payment reopens the bill; write-off clears the debt", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-void");
  const order = await placeOrder(shop.id, item.id, customer.phone, ownerId);

  const paid = await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: 12000,
    method: "cash",
    performedBy: ownerId,
  });
  assert.equal(
    (await orders().findById(shop.id, order.id))?.paymentStatus,
    "paid",
  );

  await new VoidTabPaymentUseCase(orders(), credit()).execute(
    shop.id,
    paid.payment.id,
    ownerId,
    "บันทึกผิด",
  );
  assert.equal(
    (await orders().findById(shop.id, order.id))?.paymentStatus,
    "unpaid",
  );
  assert.equal(
    (await credit().findAccount(shop.id, customer.id))?.outstandingSatang,
    12000,
  );

  await new WriteOffTabBillUseCase(orders(), credit()).execute({
    shopId: shop.id,
    customerId: customer.id,
    orderId: order.id,
    performedBy: ownerId,
    reason: "ติดต่อไม่ได้",
  });
  assert.equal(
    (await credit().findAccount(shop.id, customer.id))?.outstandingSatang,
    0,
  );
});

test("aging summary buckets open bills and totals overdue debt", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-aging", 10000);
  const first = await placeOrder(shop.id, item.id, customer.phone, ownerId);
  const second = await placeOrder(shop.id, item.id, customer.phone, ownerId);
  const now = Date.now();
  await db
    .update(schema.orders)
    .set({ dueAt: new Date(now - 35 * 86_400_000).toISOString() })
    .where(eq(schema.orders.id, first.id));
  await db
    .update(schema.orders)
    .set({ dueAt: new Date(now - 3 * 86_400_000).toISOString() })
    .where(eq(schema.orders.id, second.id));

  const summary = await credit().agingSummary(shop.id);
  assert.equal(summary.totalOutstandingSatang, 20000);
  assert.equal(summary.totalBills, 2);
  assert.equal(summary.totalCustomers, 1);
  assert.equal(summary.overdueOutstandingSatang, 20000);
  assert.equal(summary.overdueBills, 2);
  assert.equal(summary.overdueCustomers, 1);
  const byBucket = Object.fromEntries(
    summary.buckets.map((b) => [b.bucket, b.outstandingSatang]),
  );
  assert.deepEqual(byBucket, {
    current: 0,
    "1-7": 10000,
    "8-30": 0,
    "30+": 10000,
  });

  const other = await seedShop("tab-aging-other");
  const empty = await credit().agingSummary(other.shop.id);
  assert.equal(empty.totalBills, 0);
  assert.equal(empty.totalOutstandingSatang, 0);
});

test("counter deposit is deducted before charging the credit line", async () => {
  // ฿120 order with a ฿100 limit: full tab is over-limit, but ฿30 deposit
  // leaves ฿90 to put on the tab — allowed.
  const { shop, ownerId, customer, item } = await setup(
    "tab-deposit",
    12000,
    10000,
  );
  await assert.rejects(
    placeOrder(shop.id, item.id, customer.phone, ownerId),
    /เกินวงเงิน/,
  );

  const order = await placeOrder(shop.id, item.id, customer.phone, ownerId, {
    depositSatang: 3000,
  });
  assert.equal(order.depositSatang, 3000);
  assert.equal(
    (await credit().findAccount(shop.id, customer.id))?.outstandingSatang,
    9000,
  );
  let bills = await credit().listOpenBills(shop.id, customer.id);
  assert.equal(bills.length, 1);
  assert.equal(bills[0].totalSatang, 12000);
  assert.equal(bills[0].paidSatang, 3000);
  assert.equal(bills[0].outstandingSatang, 9000);

  // Settling the remaining ฿90 closes the bill and marks the whole order paid.
  await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: 9000,
    method: "cash",
    performedBy: ownerId,
  });
  assert.equal(
    (await orders().findById(shop.id, order.id))?.paymentStatus,
    "paid",
  );
  bills = await credit().listOpenBills(shop.id, customer.id);
  assert.equal(bills.length, 0);

  // Cancelling an unpaid deposit order reverses only the credit portion.
  const second = await placeOrder(shop.id, item.id, customer.phone, ownerId, {
    depositSatang: 3000,
  });
  await new AdvanceOrderStatusUseCase(orders(), credit()).execute(
    shop.id,
    second.id,
    "cancelled",
  );
  assert.equal(
    (await credit().findAccount(shop.id, customer.id))?.outstandingSatang,
    0,
  );
});

test("auto limit increase fires after 3 on-time bills and resets on late", async () => {
  const { shop, ownerId, customer, item } = await setup(
    "tab-auto-increase",
    10000,
    100000, // ฿1,000
  );
  await credit().updateAccount(shop.id, customer.id, {
    autoIncreaseEnabled: true,
  });

  for (let i = 0; i < 2; i++) {
    const order = await placeOrder(shop.id, item.id, customer.phone, ownerId);
    const res = await settleUseCase().execute({
      shopId: shop.id,
      customerId: customer.id,
      amountSatang: order.totalSatang,
      method: "cash",
      performedBy: ownerId,
    });
    assert.equal(res.autoIncreased, false);
  }
  let account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.onTimeStreak, 2);
  assert.equal(account?.creditLimitSatang, 100000);

  const third = await placeOrder(shop.id, item.id, customer.phone, ownerId);
  const thirdRes = await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: third.totalSatang,
    method: "cash",
    performedBy: ownerId,
  });
  assert.equal(thirdRes.autoIncreased, true);
  account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.creditLimitSatang, 110000);
  assert.equal(account?.onTimeStreak, 0);

  // A late-closed bill resets the streak and does not increase the limit.
  const late = await placeOrder(shop.id, item.id, customer.phone, ownerId);
  await db
    .update(schema.orders)
    .set({ dueAt: new Date(Date.now() - 86_400_000).toISOString() })
    .where(eq(schema.orders.id, late.id));
  const lateRes = await settleUseCase().execute({
    shopId: shop.id,
    customerId: customer.id,
    amountSatang: late.totalSatang,
    method: "cash",
    performedBy: ownerId,
  });
  assert.equal(lateRes.autoIncreased, false);
  account = await credit().findAccount(shop.id, customer.id);
  assert.equal(account?.onTimeStreak, 0);
  assert.equal(account?.creditLimitSatang, 110000);
});

test("another shop cannot read or settle the account", async () => {
  const a = await setup("tab-tenant-a");
  const b = await setup("tab-tenant-b");
  const order = await placeOrder(a.shop.id, a.item.id, a.customer.phone, a.ownerId);

  assert.equal(await credit().findAccount(b.shop.id, a.customer.id), null);
  assert.equal(await orders().findById(b.shop.id, order.id), null);
  await assert.rejects(
    settleUseCase().execute({
      shopId: b.shop.id,
      customerId: a.customer.id,
      amountSatang: 100,
      method: "cash",
      performedBy: b.ownerId,
    }),
    /ไม่พบบัญชีเงินเชื่อ/,
  );
});

test("tab order is denied when the account lacks ID-card photo/consent", async () => {
  const { shop, ownerId, customer, item } = await setup("tab-missing-idcard");
  await credit().updateAccount(shop.id, customer.id, {
    idCardPhotoKey: null,
    idCardPhotoUploadedAt: null,
    idCardPhotoUploadedBy: null,
    idCardConsentAt: null,
    idCardConsentVersion: null,
  });

  await assert.rejects(
    () => placeOrder(shop.id, item.id, customer.phone, ownerId),
    /รูปบัตรประชาชน/,
  );
});
