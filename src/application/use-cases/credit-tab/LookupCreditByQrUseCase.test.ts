import { before, test } from "node:test";
import assert from "node:assert/strict";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";
import { LookupCreditByQrUseCase } from "./LookupCreditByQrUseCase";

before(async () => {
  await migrateTestDb();
});

function lookup() {
  return new LookupCreditByQrUseCase(
    container.customerRepository,
    container.customerCreditRepository,
  );
}

async function seedCustomer(slug: string, phone: string, name: string) {
  const { shop, ownerId } = await seedShop(slug);
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    phone,
    name,
  );
  return { shop, ownerId, customer };
}

async function seedCreditBill(
  slug: string,
  phone = "0812345678",
  name = "สมชาย",
) {
  const { shop, ownerId, customer } = await seedCustomer(slug, phone, name);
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
    priceSatang: 12_000,
  });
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
    customerName: customer.displayName ?? name,
    performedBy: ownerId,
    channel: "counter",
    cart: [{ menuItemId: item.id, quantity: 1 }],
  });
  return { shop, ownerId, customer, order };
}

test("LookupCreditByQrUseCase: bare code, claim URL and legacy URL resolve to account + open bills", async () => {
  const { shop, customer, order } = await seedCreditBill("qr-lookup-happy");
  const input = [
    customer.publicCode,
    `https://shop.example/s/${shop.slug}/member/claim?code=${customer.publicCode}&sig=abc123`,
    `https://shop.example/s/${shop.slug}?c=${customer.publicCode}`,
  ];

  for (const scanned of input) {
    const found = await lookup().execute(shop.id, scanned);
    assert.ok(found, scanned);
    assert.equal(found.customer.id, customer.id);
    assert.equal(found.account?.outstandingSatang, 12_000);
    assert.equal(found.bills.length, 1);
    assert.equal(found.bills[0].orderId, order.id);
    assert.equal(found.bills[0].outstandingSatang, 12_000);
  }
});

test("LookupCreditByQrUseCase: customer without a credit account resolves with empty bills", async () => {
  const { shop, customer } = await seedCustomer(
    "qr-lookup-no-account",
    "0899999999",
    "ลูกค้าทั่วไป",
  );
  const found = await lookup().execute(shop.id, customer.publicCode);
  assert.ok(found);
  assert.equal(found.customer.id, customer.id);
  assert.equal(found.account, null);
  assert.deepEqual(found.bills, []);
});

test("LookupCreditByQrUseCase: scoped to the scanning shop; cross-shop codes return null", async () => {
  const a = await seedCreditBill("qr-lookup-shop-a");
  const b = await seedCustomer("qr-lookup-shop-b", "0877777777", "ลูกค้าร้าน B");

  assert.equal(
    await lookup().execute(b.shop.id, a.customer.publicCode),
    null,
    "shop B must not resolve shop A's customer QR",
  );
  assert.equal(
    await lookup().execute(a.shop.id, b.customer.publicCode),
    null,
    "shop A must not resolve shop B's customer QR",
  );
  const found = await lookup().execute(a.shop.id, a.customer.publicCode);
  assert.equal(found?.customer.id, a.customer.id);
});

test("LookupCreditByQrUseCase: rejected/malformed codes and erased customers return null", async () => {
  const { shop, customer } = await seedCreditBill("qr-lookup-invalid");

  assert.equal(await lookup().execute(shop.id, ""), null);
  assert.equal(await lookup().execute(shop.id, "   "), null);
  assert.equal(await lookup().execute(shop.id, "no-such-code"), null);
  assert.equal(await lookup().execute(shop.id, "x".repeat(65)), null);
  assert.equal(await lookup().execute(shop.id, "erased:anything"), null);
  assert.equal(
    await lookup().execute(shop.id, `erased:${customer.id}`),
    null,
  );

  await container.customerRepository.anonymize(customer.id);
  assert.equal(
    await lookup().execute(shop.id, customer.publicCode),
    null,
    "a PDPA-erased customer QR must not resolve",
  );
});
