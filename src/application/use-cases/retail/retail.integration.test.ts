import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { CreateProductUseCase } from "./CreateProductUseCase";
import { UpdateProductUseCase } from "./UpdateProductUseCase";
import { AdjustStockUseCase } from "./AdjustStockUseCase";
import {
  ListInventoryMovementsUseCase,
  ListProductsUseCase,
} from "./ListRetailUseCases";
import { UpdateRetailModuleSettingsUseCase } from "./UpdateRetailModuleSettingsUseCase";
import { CheckLowStockNotificationsUseCase } from "./CheckLowStockNotificationsUseCase";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";

before(async () => {
  await migrateTestDb();
});

const products = () => container.productRepository;
const shops = () => container.shopRepository;
const orders = () => container.orderRepository;
const items = () => container.menuItemRepository;
const customers = () => container.customerRepository;

async function retailShop(slug: string, enabled = true) {
  const seeded = await seedShop(slug);
  if (enabled) {
    await new UpdateRetailModuleSettingsUseCase(shops()).execute(
      seeded.shop.id,
      { retailEnabled: true },
    );
  }
  return seeded;
}

function placeOrder() {
  return new PlaceOrderUseCase(
    orders(),
    items(),
    customers(),
    shops(),
    undefined,
    undefined,
    undefined,
    products(),
  );
}

async function createProduct(
  shopId: string,
  overrides: Partial<Parameters<CreateProductUseCase["execute"]>[0]> = {},
) {
  return new CreateProductUseCase(products(), shops()).execute({
    shopId,
    name: "น้ำเปล่า",
    priceSatang: 1000,
    stockQty: 5,
    lowStockThreshold: 2,
    ...overrides,
  });
}

test("retail module gate: shop toggle requires admin allow; product ops require effective module", async () => {
  const { shop } = await retailShop("retail-gate", false);
  await assert.rejects(
    new CreateProductUseCase(products(), shops()).execute({
      shopId: shop.id,
      name: "น้ำ",
      priceSatang: 1000,
    }),
    /ยังไม่เปิดใช้งาน/,
  );

  await new UpdateRetailModuleSettingsUseCase(shops()).execute(shop.id, {
    retailEnabled: true,
  });
  const p = await createProduct(shop.id);
  assert.equal(p.stockQty, 5);

  await shops().setRetailAllowedByAdmin(shop.id, false);
  await assert.rejects(
    new CreateProductUseCase(products(), shops()).execute({
      shopId: shop.id,
      name: "ขนม",
      priceSatang: 500,
    }),
    /ยังไม่เปิดใช้งาน/,
  );
});

test("create product records initial stock as a purchase movement; adjustStock updates ledger", async () => {
  const { shop } = await retailShop("retail-stock");
  const p = await createProduct(shop.id, { stockQty: 5, lowStockThreshold: 2 });
  assert.equal(p.stockQty, 5);

  const movements = await new ListInventoryMovementsUseCase(
    container.inventoryRepository,
  ).execute(shop.id, { productId: p.id });
  assert.equal(movements.length, 1);
  assert.equal(movements[0].type, "purchase");
  assert.equal(movements[0].qtyDelta, 5);
  assert.equal(movements[0].balanceAfter, 5);

  const res = await new AdjustStockUseCase(products()).execute({
    shopId: shop.id,
    productId: p.id,
    type: "purchase",
    qtyDelta: 3,
    note: "เติมตู้",
  });
  assert.equal(res.product.stockQty, 8);
  assert.equal(res.movement.balanceAfter, 8);

  await assert.rejects(
    new AdjustStockUseCase(products()).execute({
      shopId: shop.id,
      productId: p.id,
      type: "waste",
      qtyDelta: -99,
    }),
    /สต็อกไม่พอ/,
  );
  const after = await products().findById(shop.id, p.id);
  assert.equal(after?.stockQty, 8, "failed adjustment does not change stock");
});

test("counter sale deducts stock atomically, snapshots product line, and sets saleType=retail", async () => {
  const { shop } = await retailShop("retail-sale");
  const p = await createProduct(shop.id, { stockQty: 5, lowStockThreshold: 2 });

  const order = await placeOrder().execute({
    shopId: shop.id,
    channel: "counter",
    paymentMethod: "cash",
    cart: [{ productId: p.id, quantity: 2 }],
  });

  assert.equal(order.saleType, "retail");
  assert.equal(order.totalSatang, 2000);
  assert.equal(order.items.length, 1);
  const line = order.items[0];
  assert.equal(line.lineKind, "product");
  assert.equal(line.refId, p.id);
  assert.equal(line.menuItemId, null);
  assert.equal(line.nameSnapshot, "น้ำเปล่า");
  assert.equal(line.unitPriceSatang, 1000);
  assert.equal(line.metadata?.unit, "ชิ้น");

  const after = await products().findById(shop.id, p.id);
  assert.equal(after?.stockQty, 3);

  const movements = await new ListInventoryMovementsUseCase(
    container.inventoryRepository,
  ).execute(shop.id, { productId: p.id });
  const sale = movements.find((m) => m.type === "sale");
  assert.ok(sale);
  assert.equal(sale.qtyDelta, -2);
  assert.equal(sale.balanceAfter, 3);
  assert.equal(sale.orderId, order.id);
});

test("oversell is rejected and rolls back (no order, stock unchanged)", async () => {
  const { shop } = await retailShop("retail-oversell");
  const p = await createProduct(shop.id, { stockQty: 3 });

  await assert.rejects(
    placeOrder().execute({
      shopId: shop.id,
      channel: "counter",
      paymentMethod: "cash",
      cart: [{ productId: p.id, quantity: 5 }],
    }),
    /สต็อกไม่พอ/,
  );

  const after = await products().findById(shop.id, p.id);
  assert.equal(after?.stockQty, 3);
  assert.equal(await orders().countByShop(shop.id), 0, "failed sale creates no order");
});

test("product lines are counter/kiosk-only, require effective module, active product, and same shop", async () => {
  const { shop } = await retailShop("retail-guards");
  const other = await retailShop("retail-other");
  const p = await createProduct(shop.id);
  const otherProduct = await createProduct(other.shop.id);

  // Public online ordering may never sell counter/retail stock.
  await assert.rejects(
    placeOrder().execute({
      shopId: shop.id,
      channel: "online",
      paymentMethod: "cash",
      cart: [{ productId: p.id, quantity: 1 }],
    }),
    /เคาน์เตอร์/,
  );

  // The shop's activated kiosk device CAN sell retail products.
  const kioskOrder = await placeOrder().execute({
    shopId: shop.id,
    channel: "kiosk",
    paymentMethod: "cash",
    cart: [{ productId: p.id, quantity: 1 }],
  });
  assert.equal(kioskOrder.saleType, "retail");
  assert.equal(kioskOrder.items[0]?.lineKind, "product");

  await assert.rejects(
    placeOrder().execute({
      shopId: shop.id,
      channel: "counter",
      paymentMethod: "cash",
      cart: [{ productId: otherProduct.id, quantity: 1 }],
    }),
    /ไม่พบสินค้า/,
  );

  await new UpdateProductUseCase(products()).execute(shop.id, p.id, {
    isActive: false,
  });
  await assert.rejects(
    placeOrder().execute({
      shopId: shop.id,
      channel: "counter",
      paymentMethod: "cash",
      cart: [{ productId: p.id, quantity: 1 }],
    }),
    /ปิดการขาย/,
  );

  const fresh = await createProduct(shop.id);
  await new UpdateRetailModuleSettingsUseCase(shops()).execute(shop.id, {
    retailEnabled: false,
  });
  await assert.rejects(
    placeOrder().execute({
      shopId: shop.id,
      channel: "counter",
      paymentMethod: "cash",
      cart: [{ productId: fresh.id, quantity: 1 }],
    }),
    /ยังไม่เปิดใช้งาน/,
  );
});

test("tenant isolation: cannot read/update/adjust another shop's product", async () => {
  const a = await retailShop("retail-tenant-a");
  const b = await retailShop("retail-tenant-b");
  const p = await createProduct(a.shop.id);

  assert.equal(await products().findById(b.shop.id, p.id), null);
  assert.equal(
    (await new ListProductsUseCase(products()).execute(b.shop.id)).length,
    0,
  );
  await assert.rejects(
    new UpdateProductUseCase(products()).execute(b.shop.id, p.id, {
      name: "hacked",
    }),
    /ไม่พบสินค้า/,
  );
  await assert.rejects(
    new AdjustStockUseCase(products()).execute({
      shopId: b.shop.id,
      productId: p.id,
      type: "purchase",
      qtyDelta: 1,
    }),
    /ไม่พบสินค้า/,
  );
});

test("untracked product sells without stock checks and writes no movement", async () => {
  const { shop } = await retailShop("retail-untracked");
  const p = await createProduct(shop.id, {
    trackStock: false,
    stockQty: 0,
    lowStockThreshold: 5,
  });
  const order = await placeOrder().execute({
    shopId: shop.id,
    channel: "counter",
    paymentMethod: "cash",
    cart: [{ productId: p.id, quantity: 10 }],
  });
  assert.equal(order.saleType, "retail");
  const after = await products().findById(shop.id, p.id);
  assert.equal(after?.stockQty, 0);
  const movements = await new ListInventoryMovementsUseCase(
    container.inventoryRepository,
  ).execute(shop.id, { productId: p.id });
  assert.equal(movements.length, 0);
});

test("low-stock notification fires once per product per window", async () => {
  const { shop, ownerId } = await retailShop("retail-lowstock");
  const p = await createProduct(shop.id, { stockQty: 4, lowStockThreshold: 2 });
  await placeOrder().execute({
    shopId: shop.id,
    channel: "counter",
    paymentMethod: "cash",
    cart: [{ productId: p.id, quantity: 2 }],
  });
  assert.equal((await products().findById(shop.id, p.id))?.stockQty, 2);

  const notify = () =>
    new CheckLowStockNotificationsUseCase({
      products: container.productRepository,
      rateLimit: container.rateLimitRepository,
      notificationService: container.notificationService,
    }).execute(shop.id);

  assert.equal(await notify(), 1);
  assert.equal(await notify(), 0, "deduped within the window");

  const notes = await container.notificationRepository.listByUser(ownerId);
  const low = notes.filter((n) => n.type === "low_stock");
  assert.equal(low.length, 1);
  assert.match(low[0].title, /สต็อกต่ำ/);
  assert.equal(low[0].linkUrl, "/shop/products");
});
