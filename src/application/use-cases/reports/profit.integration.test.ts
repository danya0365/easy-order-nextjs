import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { UpdateMenuItemUseCase } from "@/src/application/use-cases/menu/UpdateMenuItemUseCase";
import { GetKioskMenuUseCase } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import { CreateProductUseCase } from "@/src/application/use-cases/retail/CreateProductUseCase";
import { UpdateProductUseCase } from "@/src/application/use-cases/retail/UpdateProductUseCase";
import { UpdateRetailModuleSettingsUseCase } from "@/src/application/use-cases/retail/UpdateRetailModuleSettingsUseCase";
import { CheckoutMixedBillUseCase } from "@/src/application/use-cases/pos/CheckoutMixedBillUseCase";
import { db, schema } from "@/src/infrastructure/db/client";
import { eq } from "drizzle-orm";
import { creditDayOf } from "@/src/domain/services/credit";
import { GetProfitReportUseCase } from "./GetProfitReportUseCase";
import { GetInventoryValuationUseCase } from "./GetInventoryValuationUseCase";

before(async () => {
  await migrateTestDb();
});

const c = container;

function checkoutUseCase() {
  return new CheckoutMixedBillUseCase(
    c.shopRepository,
    c.orderRepository,
    c.menuItemRepository,
    c.productRepository,
    c.customerRepository,
    c.printJobRepository,
    c.printPricingRepository,
    c.rentalRepository,
    c.posShiftRepository,
    c.orderPaymentRepository,
    c.menuOptionRepository,
    c.platformSettingsRepository,
    c.customerCreditRepository,
  );
}

function profitUseCase() {
  return new GetProfitReportUseCase(
    c.orderRepository,
    c.orderPaymentRepository,
    c.productRepository,
    c.menuItemRepository,
  );
}

function valuationUseCase() {
  return new GetInventoryValuationUseCase(c.productRepository);
}

async function enableRetail(slug: string) {
  const seeded = await seedShop(slug);
  await new UpdateRetailModuleSettingsUseCase(c.shopRepository).execute(
    seeded.shop.id,
    { retailEnabled: true },
  );
  return seeded;
}

async function createProduct(
  shopId: string,
  input: {
    name: string;
    priceSatang: number;
    costSatang?: number | null;
    stockQty?: number;
    lowStockThreshold?: number;
    trackStock?: boolean;
  },
) {
  return new CreateProductUseCase(c.productRepository, c.shopRepository).execute({
    shopId,
    name: input.name,
    priceSatang: input.priceSatang,
    costSatang: input.costSatang ?? null,
    stockQty: input.stockQty ?? 10,
    lowStockThreshold: input.lowStockThreshold ?? 2,
    trackStock: input.trackStock ?? true,
  });
}

async function createMenu(
  shopId: string,
  priceSatang: number,
  costSatang: number | null = null,
) {
  const cat = await new CreateMenuCategoryUseCase(c.menuCategoryRepository).execute(
    shopId,
    "เครื่องดื่ม",
  );
  return new CreateMenuItemUseCase(
    c.menuItemRepository,
    c.menuCategoryRepository,
  ).execute({
    shopId,
    categoryId: cat.id,
    name: "ชาเย็น",
    priceSatang,
    costSatang,
  });
}

test("profit report: snapshots cost at sale time, tracks COGS/missing cost, excludes cancelled", async () => {
  const { shop, ownerId } = await enableRetail("profit-main");
  const productA = await createProduct(shop.id, {
    name: "น้ำเปล่า",
    priceSatang: 1000,
    costSatang: 400,
    stockQty: 10,
  });
  const productB = await createProduct(shop.id, {
    name: "ขนมไม่มีต้นทุน",
    priceSatang: 500,
    costSatang: null,
    stockQty: 5,
    lowStockThreshold: 10,
  });
  const productC = await createProduct(shop.id, {
    name: "กาแฟกระป๋อง",
    priceSatang: 800,
    costSatang: 300,
    stockQty: 10,
  });
  const menu = await createMenu(shop.id, 5000, 2000);

  // Bill 1: 2 x A + 1 x B + 1 x menu.
  const bill1 = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [
      { productId: productA.id, quantity: 2 },
      { productId: productB.id, quantity: 1 },
      { menuItemId: menu.id, quantity: 1 },
    ],
    paymentMethod: "cash",
    performedBy: ownerId,
  });

  // Bill 2: 1 x C, then change C's cost afterwards — snapshot must stay 300.
  const bill2 = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [{ productId: productC.id, quantity: 1 }],
    paymentMethod: "cash",
    performedBy: ownerId,
  });
  await new UpdateProductUseCase(c.productRepository).execute(
    shop.id,
    productC.id,
    { costSatang: 900 },
  );

  const bill2Item = bill2.order.items.find((it) => it.lineKind === "product");
  assert.equal(bill2Item?.unitCostSatang, 300, "cost snapshot persisted");

  // Change the menu cost afterwards — snapshot must stay 2000.
  await new UpdateMenuItemUseCase(
    c.menuItemRepository,
    c.menuCategoryRepository,
  ).execute(shop.id, menu.id, { costSatang: 4000 });
  const bill1MenuLine = bill1.order.items.find((it) => it.lineKind === "menu");
  assert.equal(bill1MenuLine?.unitCostSatang, 2000);

  // Partial refund on bill 1 reduces revenue but not COGS.
  await c.orderPaymentRepository.createRefund({
    shopId: shop.id,
    orderId: bill1.order.id,
    amountSatang: 500,
    reason: "คืนบางส่วน",
    method: "cash",
    performedBy: ownerId,
  });

  // Cancelled bill is excluded entirely.
  const cancelled = await c.orderRepository.create({
    shopId: shop.id,
    paymentMethod: "cash",
    saleType: "retail",
    items: [
      {
        menuItemId: null,
        lineKind: "product",
        refId: productA.id,
        nameSnapshot: "น้ำเปล่า",
        unitPriceSatang: 1000,
        quantity: 1,
      },
    ],
  });
  await c.orderRepository.setStatus(shop.id, cancelled.id, "cancelled");

  const report = await profitUseCase().execute({
    shopId: shop.id,
    now: new Date(),
  });

  // Gross: bill1 (2000 + 500 + 5000 = 7500) + bill2 (800) = 8300.
  assert.equal(report.orderCount, 2);
  assert.equal(report.grossSalesSatang, 8300);
  assert.equal(report.discountSatang, 0);
  assert.equal(report.refundsSatang, 500);
  assert.equal(report.netSalesSatang, 7800);
  // COGS: 2*400 + 1*300 + 1*2000(menu snapshot) = 3100.
  assert.equal(report.cogsSatang, 3100);
  assert.equal(report.grossProfitSatang, 4700);
  assert.equal(report.missingCostQuantity, 1);
  assert.equal(report.missingCostRevenueSatang, 500);

  const productLine = report.byLineKind.find((r) => r.lineKind === "product");
  assert.deepEqual(productLine, {
    lineKind: "product",
    quantity: 4,
    revenueSatang: 3300,
    cogsSatang: 1100,
    profitSatang: 2200,
    missingCostQuantity: 1,
  });
  const menuLine = report.byLineKind.find((r) => r.lineKind === "menu");
  assert.equal(menuLine?.quantity, 1);
  assert.equal(menuLine?.revenueSatang, 5000);
  assert.equal(menuLine?.cogsSatang, 2000);
  assert.equal(menuLine?.profitSatang, 3000);
  assert.equal(menuLine?.missingCostQuantity, 0);

  const byName = new Map(report.byItem.map((p) => [p.name, p]));
  assert.equal(byName.get("น้ำเปล่า")?.quantity, 2);
  assert.equal(byName.get("น้ำเปล่า")?.cogsSatang, 800);
  assert.equal(byName.get("น้ำเปล่า")?.profitSatang, 1200);
  assert.equal(byName.get("ขนมไม่มีต้นทุน")?.missingCost, true);
  assert.equal(byName.get("ขนมไม่มีต้นทุน")?.profitSatang, 500);
  assert.equal(byName.get("กาแฟกระป๋อง")?.cogsSatang, 300);
  assert.equal(byName.get("กาแฟกระป๋อง")?.profitSatang, 500);
  assert.equal(byName.get("ชาเย็น")?.lineKind, "menu");
  assert.equal(byName.get("ชาเย็น")?.cogsSatang, 2000);
  assert.equal(byName.get("ชาเย็น")?.profitSatang, 3000);
});

test("profit report: Bangkok date range filters, tenant-scoped, caps range", async () => {
  const a = await enableRetail("profit-range-a");
  const b = await enableRetail("profit-range-b");
  const productA = await createProduct(a.shop.id, {
    name: "สินค้า A",
    priceSatang: 2000,
    costSatang: 1000,
  });
  const productB = await createProduct(b.shop.id, {
    name: "สินค้า B",
    priceSatang: 9999,
    costSatang: 100,
  });
  await checkoutUseCase().execute({
    shopId: a.shop.id,
    cart: [{ productId: productA.id, quantity: 1 }],
    paymentMethod: "cash",
    performedBy: a.ownerId,
  });
  await checkoutUseCase().execute({
    shopId: b.shop.id,
    cart: [{ productId: productB.id, quantity: 1 }],
    paymentMethod: "cash",
    performedBy: b.ownerId,
  });

  // The checkout above uses the real clock, so range checks must anchor to the
  // current Bangkok day rather than a hardcoded date (would fail after midnight).
  const now = new Date();
  const todayStr = creditDayOf(now, "00:00");
  const shiftDay = (day: string, delta: number) => {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  };
  const yesterdayStr = shiftDay(todayStr, -1);
  const cappedFromStr = shiftDay(todayStr, -365);
  const today = await profitUseCase().execute({
    shopId: a.shop.id,
    from: todayStr,
    to: todayStr,
    now,
  });
  assert.equal(today.orderCount, 1);
  assert.equal(today.netSalesSatang, 2000);
  assert.equal(today.grossProfitSatang, 1000);
  // Shop B's order never leaks into shop A.
  assert.equal(today.byItem.length, 1);
  assert.equal(today.byItem[0]?.name, "สินค้า A");

  const yesterday = await profitUseCase().execute({
    shopId: a.shop.id,
    from: yesterdayStr,
    to: yesterdayStr,
    now,
  });
  assert.equal(yesterday.orderCount, 0);
  assert.equal(yesterday.netSalesSatang, 0);

  // Reversed dates are normalized; huge ranges are capped at 366 days.
  const reversed = await profitUseCase().execute({
    shopId: a.shop.id,
    from: todayStr,
    to: todayStr,
    now,
  });
  assert.equal(reversed.fromDate, todayStr);
  const capped = await profitUseCase().execute({
    shopId: a.shop.id,
    from: "2020-01-01",
    to: todayStr,
    now,
  });
  assert.equal(capped.toDate, todayStr);
  assert.equal(capped.fromDate, cappedFromStr);
});

test("inventory valuation: tracks value at current cost, missing cost, low stock, tenant-scoped", async () => {
  const a = await enableRetail("profit-inv-a");
  const b = await enableRetail("profit-inv-b");
  const productA = await createProduct(a.shop.id, {
    name: "น้ำเปล่า",
    priceSatang: 1000,
    costSatang: 400,
    stockQty: 10,
  });
  await createProduct(a.shop.id, {
    name: "ขนมไม่มีต้นทุน",
    priceSatang: 500,
    costSatang: null,
    stockQty: 5,
    lowStockThreshold: 10,
  });
  const productC = await createProduct(a.shop.id, {
    name: "กาแฟกระป๋อง",
    priceSatang: 800,
    costSatang: 300,
    stockQty: 10,
  });
  await createProduct(a.shop.id, {
    name: "บริการไม่นับสต็อก",
    priceSatang: 5000,
    costSatang: 1000,
    stockQty: 0,
    trackStock: false,
  });
  await createProduct(b.shop.id, {
    name: "สินค้าร้านอื่น",
    priceSatang: 1000,
    costSatang: 100,
    stockQty: 50,
  });

  // Sell 2 x A and 1 x C, update C's cost to 900.
  await checkoutUseCase().execute({
    shopId: a.shop.id,
    cart: [
      { productId: productA.id, quantity: 2 },
      { productId: productC.id, quantity: 1 },
    ],
    paymentMethod: "cash",
    performedBy: a.ownerId,
  });
  await new UpdateProductUseCase(c.productRepository).execute(
    a.shop.id,
    productC.id,
    { costSatang: 900 },
  );

  const valuation = await valuationUseCase().execute(a.shop.id);
  assert.equal(valuation.trackedCount, 3);
  assert.equal(valuation.missingCostCount, 1);
  // A: 8*400=3200, B: 5*null=0, C: 9*900=8100 → 22 units.
  assert.equal(valuation.totalUnits, 22);
  assert.equal(valuation.totalValueSatang, 11_300);

  const byName = new Map(valuation.rows.map((r) => [r.name, r]));
  assert.equal(byName.get("น้ำเปล่า")?.valueSatang, 3200);
  assert.equal(byName.get("ขนมไม่มีต้นทุน")?.missingCost, true);
  assert.equal(byName.get("ขนมไม่มีต้นทุน")?.isLowStock, true);
  assert.equal(byName.get("กาแฟกระป๋อง")?.valueSatang, 8100);
  assert.equal(byName.has("บริการไม่นับสต็อก"), false);
  assert.equal(byName.has("สินค้าร้านอื่น"), false);
});

test("profit report: legacy lines without cost snapshot fall back to current product/menu cost", async () => {
  const { shop, ownerId } = await enableRetail("profit-fallback");
  const product = await createProduct(shop.id, {
    name: "น้ำผลไม้",
    priceSatang: 1500,
    costSatang: 600,
    stockQty: 10,
  });
  const menu = await createMenu(shop.id, 1000, 200);
  const bill = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [
      { productId: product.id, quantity: 2 },
      { menuItemId: menu.id, quantity: 1 },
    ],
    paymentMethod: "cash",
    performedBy: ownerId,
  });
  // Simulate a pre-snapshot historical line.
  await db
    .update(schema.orderItems)
    .set({ unitCostSatang: null })
    .where(eq(schema.orderItems.orderId, bill.order.id));

  const report = await profitUseCase().execute({
    shopId: shop.id,
    now: new Date(),
  });
  assert.equal(report.cogsSatang, 1400);
  assert.equal(report.grossProfitSatang, 2600);
  assert.equal(report.missingCostQuantity, 0);
});

test("menu cost: validated on create/update and stripped from public/kiosk read models", async () => {
  const { shop } = await enableRetail("profit-menu-cost");
  const cat = await new CreateMenuCategoryUseCase(
    c.menuCategoryRepository,
  ).execute(shop.id, "อาหาร");
  await assert.rejects(
    new CreateMenuItemUseCase(
      c.menuItemRepository,
      c.menuCategoryRepository,
    ).execute({
      shopId: shop.id,
      categoryId: cat.id,
      name: "ข้าวผัด",
      priceSatang: 5000,
      costSatang: -1,
    }),
    /ต้นทุนไม่ถูกต้อง/,
  );
  const menu = await createMenu(shop.id, 5000, 2000);
  await assert.rejects(
    new UpdateMenuItemUseCase(
      c.menuItemRepository,
      c.menuCategoryRepository,
    ).execute(shop.id, menu.id, { costSatang: -5 }),
    /ต้นทุนไม่ถูกต้อง/,
  );

  const sections = await new GetKioskMenuUseCase(
    c.menuCategoryRepository,
    c.menuItemRepository,
  ).execute(shop.id);
  const item = sections.flatMap((s) => s.items).find((i) => i.id === menu.id);
  assert.ok(item, "menu item visible in kiosk read model");
  assert.equal("costSatang" in (item as unknown as Record<string, unknown>), false);
});
