import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { CreateProductUseCase } from "@/src/application/use-cases/retail/CreateProductUseCase";
import { UpdateRetailModuleSettingsUseCase } from "@/src/application/use-cases/retail/UpdateRetailModuleSettingsUseCase";
import { UpdateRentalModuleSettingsUseCase } from "@/src/application/use-cases/rental/UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "@/src/application/use-cases/rental/CreateRentalResourceUseCase";
import { StartRentalSessionUseCase } from "@/src/application/use-cases/rental/StartRentalSessionUseCase";
import { StopRentalSessionUseCase } from "@/src/application/use-cases/rental/StopRentalSessionUseCase";
import { CreateWalkInPrintJobUseCase } from "@/src/application/use-cases/print/CreateWalkInPrintJobUseCase";
import { ManageMenuOptionsUseCase } from "@/src/application/use-cases/menu/MenuOptionUseCases";
import { CheckoutMixedBillUseCase } from "./CheckoutMixedBillUseCase";
import { SplitPaymentUseCase } from "./SplitPaymentUseCase";
import { RefundOrderUseCase } from "./RefundOrderUseCase";
import { PosServiceError } from "./pos-errors";
import { OpenShiftUseCase } from "@/src/application/use-cases/shift/OpenShiftUseCase";
import { CloseShiftUseCase } from "@/src/application/use-cases/shift/CloseShiftUseCase";
import { GetShiftOverviewUseCase } from "@/src/application/use-cases/shift/GetShiftOverviewUseCase";
import { GetDailyReportUseCase } from "@/src/application/use-cases/shift/GetDailyReportUseCase";
import { ShiftServiceError } from "@/src/application/use-cases/shift/shift-errors";
import { creditDayOf } from "@/src/domain/services/credit";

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

function splitUseCase() {
  return new SplitPaymentUseCase(
    c.orderRepository,
    c.orderPaymentRepository,
    c.posShiftRepository,
  );
}

function refundUseCase() {
  return new RefundOrderUseCase(
    c.orderRepository,
    c.orderPaymentRepository,
    c.posShiftRepository,
  );
}

function openShiftUseCase() {
  return new OpenShiftUseCase(c.posShiftRepository);
}

function closeShiftUseCase() {
  return new CloseShiftUseCase(
    c.posShiftRepository,
    c.orderRepository,
    c.orderPaymentRepository,
    c.rentalRepository,
  );
}

async function enableAllModules(slug: string) {
  const seeded = await seedShop(slug);
  await c.shopRepository.updateSettings(seeded.shop.id, {
    printEnabled: true,
    promptpayTarget: "0812345678",
  });
  await new UpdateRetailModuleSettingsUseCase(c.shopRepository).execute(
    seeded.shop.id,
    { retailEnabled: true },
  );
  await new UpdateRentalModuleSettingsUseCase(c.shopRepository).execute(
    seeded.shop.id,
    { rentalEnabled: true },
  );
  const shop = (await c.shopRepository.findById(seeded.shop.id))!;
  return { shop, ownerId: seeded.ownerId };
}

async function createMenu(shopId: string, priceSatang: number) {
  const cat = await new CreateMenuCategoryUseCase(
    c.menuCategoryRepository,
  ).execute(shopId, "เครื่องดื่ม");
  return new CreateMenuItemUseCase(
    c.menuItemRepository,
    c.menuCategoryRepository,
  ).execute({
    shopId,
    categoryId: cat.id,
    name: "ชาเย็น",
    priceSatang,
  });
}

async function createProduct(shopId: string, priceSatang = 1000) {
  return new CreateProductUseCase(c.productRepository, c.shopRepository).execute({
    shopId,
    name: "น้ำเปล่า",
    priceSatang,
    stockQty: 5,
    lowStockThreshold: 2,
  });
}

function startRental(shopId: string, resourceId: string, at: Date) {
  return new StartRentalSessionUseCase(
    c.shopRepository,
    c.rentalRepository,
    c.customerRepository,
  ).execute({
    shopId,
    resourceId,
    customerName: "ผู้เช่า",
    now: at,
  });
}

test("mixed bill: product + menu + print + rental in ONE order, stock/print/rental attached", async () => {
  const { shop, ownerId } = await enableAllModules("pos-mixed");
  const now = new Date();
  const menu = await createMenu(shop.id, 5000);
  const product = await createProduct(shop.id, 1000);
  const printJob = await new CreateWalkInPrintJobUseCase(
    c.shopRepository,
    c.printJobRepository,
    c.printPricingRepository,
  ).execute({
    shopId: shop.id,
    customerName: "ลูกค้าพิมพ์",
    copies: 1,
    colorMode: "bw",
    paperSize: "A4",
    sided: "single",
    pageCount: 2,
  });
  const resource = await new CreateRentalResourceUseCase(
    c.shopRepository,
    c.rentalRepository,
  ).execute({
    shopId: shop.id,
    name: "PS5 เครื่อง 1",
    hourlyRateSatang: 10_000,
    billingUnitMinutes: 60,
    minimumMinutes: 60,
    graceMinutes: 0,
  });
  const started = await startRental(shop.id, resource.id, now);
  const ended = await new StopRentalSessionUseCase(
    c.shopRepository,
    c.rentalRepository,
  ).execute({
    shopId: shop.id,
    sessionId: started.id,
    now: new Date(now.getTime() + 60 * 60_000),
  });
  assert.equal(ended.chargeSatang, 10_000);

  const shift = await openShiftUseCase().execute({
    shopId: shop.id,
    openingFloatSatang: 50_000,
    openedBy: ownerId,
  });

  const res = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [
      { productId: product.id, quantity: 2 },
      { menuItemId: menu.id, quantity: 1 },
    ],
    printJobIds: [printJob.id],
    rentalSessionIds: [started.id],
    paymentMethod: "cash",
    discountSatang: 200,
    performedBy: ownerId,
  });

  // 2*1000 + 5000 + 200 (print 2 pages bw) + 10000 - 200 discount = 17000
  assert.equal(res.order.saleType, "mixed");
  assert.equal(res.order.subtotalSatang, 17200);
  assert.equal(res.order.discountSatang, 200);
  assert.equal(res.order.totalSatang, 17_000);
  assert.equal(res.order.paymentMethod, "cash");
  assert.equal(res.order.paymentStatus, "paid");
  // Mixed bill contains a menu line → stays in the kitchen queue as pending.
  assert.equal(res.order.status, "pending");
  assert.equal(res.order.shiftId, shift.id);
  assert.deepEqual(
    res.order.items.map((i) => i.lineKind).sort(),
    ["menu", "print", "product", "rental"],
  );
  assert.equal(res.payments.length, 1);
  assert.equal(res.payments[0].amountSatang, 17_000);
  assert.equal(res.payments[0].shiftId, shift.id);

  const afterProduct = await c.productRepository.findById(shop.id, product.id);
  assert.equal(afterProduct?.stockQty, 3, "stock deducted in the order transaction");
  const afterPrint = await c.printJobRepository.findById(printJob.id);
  assert.equal(afterPrint?.paymentStatus, "paid");
  assert.equal(afterPrint?.orderId, res.order.id);
  const afterRental = await c.rentalRepository.findSessionById(shop.id, started.id);
  assert.equal(afterRental?.orderId, res.order.id);
});

test("menu options: POS checkout resolves choices from DB and snapshots them on the line", async () => {
  const { shop, ownerId } = await enableAllModules("pos-options");
  await c.platformSettingsRepository.update({ menuOptionsEnabled: true });
  await c.shopRepository.setMenuOptionsAllowedByAdmin(shop.id, true);
  try {
    const menu = await createMenu(shop.id, 4000);
    const manage = new ManageMenuOptionsUseCase(
      c.menuOptionRepository,
      c.menuItemRepository,
      c.shopRepository,
      c.platformSettingsRepository,
    );
    const sweet = await manage.createGroup(shop.id, menu.id, {
      name: "ความหวาน",
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
    });
    const less = await manage.addChoice(shop.id, sweet.id, {
      name: "หวานน้อย",
      priceDeltaSatang: 0,
    });
    const top = await manage.createGroup(shop.id, menu.id, {
      name: "ท็อปปิ้ง",
      isRequired: false,
      minSelect: 0,
      maxSelect: 2,
    });
    const pearl = await manage.addChoice(shop.id, top.id, {
      name: "ไข่มุก",
      priceDeltaSatang: 1000,
    });

    // Required option missing → rejected before any order row exists.
    await assert.rejects(
      () =>
        checkoutUseCase().execute({
          shopId: shop.id,
          cart: [{ menuItemId: menu.id, quantity: 1 }],
          paymentMethod: "cash",
        }),
      /ความหวาน/,
    );

    const res = await checkoutUseCase().execute({
      shopId: shop.id,
      cart: [
        {
          menuItemId: menu.id,
          quantity: 2,
          optionChoiceIds: [less.id, pearl.id],
        },
      ],
      paymentMethod: "cash",
      performedBy: ownerId,
    });
    assert.equal(res.order.items[0].unitPriceSatang, 5000);
    assert.equal(res.order.items[0].quantity, 2);
    assert.equal(res.order.subtotalSatang, 10_000);
    assert.equal(res.order.totalSatang, 10_000);
    assert.deepEqual(
      res.order.items[0].options.map((o) => o.choice),
      ["หวานน้อย", "ไข่มุก"],
    );
    const reread = await c.orderRepository.findById(shop.id, res.order.id);
    assert.deepEqual(
      reread?.items[0].options.map((o) => [o.choice, o.priceDeltaSatang]),
      [
        ["หวานน้อย", 0],
        ["ไข่มุก", 1000],
      ],
    );

    // Unknown / another shop's choice cannot be injected.
    await assert.rejects(
      () =>
        checkoutUseCase().execute({
          shopId: shop.id,
          cart: [
            {
              menuItemId: menu.id,
              quantity: 1,
              optionChoiceIds: ["not-a-choice"],
            },
          ],
          paymentMethod: "cash",
        }),
      /ไม่ถูกต้อง/,
    );
  } finally {
    await c.platformSettingsRepository.update({ menuOptionsEnabled: false });
  }
});

test("split payment: cash 100 + QR 50 marks bill mixed/paid; overpay rejected without side effects", async () => {
  const { shop } = await enableAllModules("pos-split");
  const menu = await createMenu(shop.id, 15_000);
  const shift = await openShiftUseCase().execute({
    shopId: shop.id,
    openingFloatSatang: 0,
  });

  // Unpaid counter bill of 150 baht.
  const order = await c.orderRepository.create({
    shopId: shop.id,
    paymentMethod: "cash",
    channel: "counter",
    shiftId: shift.id,
    items: [
      {
        menuItemId: menu.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: menu.name,
        unitPriceSatang: 15_000,
        quantity: 1,
        bonusPointsSnapshot: 0,
        options: [],
      },
    ],
  });
  assert.equal(order.totalSatang, 15_000);

  // Sum above remaining → rejected before any payment row is inserted.
  await assert.rejects(
    () =>
      splitUseCase().execute({
        shopId: shop.id,
        orderId: order.id,
        payments: [
          { method: "cash", amountSatang: 10_000 },
          { method: "promptpay_qr", amountSatang: 6_000 },
        ],
      }),
    (e: unknown) => e instanceof PosServiceError && e.code === "overpay",
  );
  assert.equal(
    (await c.orderPaymentRepository.listActivePaymentsByOrder(shop.id, order.id))
      .length,
    0,
  );

  const res = await splitUseCase().execute({
    shopId: shop.id,
    orderId: order.id,
    payments: [
      { method: "cash", amountSatang: 10_000, reference: null },
      { method: "promptpay_qr", amountSatang: 5_000, reference: "slip-1" },
    ],
    idempotencyKeyPrefix: "split-test-1",
  });
  assert.equal(res.fullyPaid, true);
  assert.equal(res.payments.length, 2);
  assert.equal(res.order.paymentStatus, "paid");
  assert.equal(res.order.paymentMethod, "mixed");
  // Bill has a menu line → paid but still pending for the kitchen.
  assert.equal(res.order.status, "pending");
  const rows = await c.orderPaymentRepository.listActivePaymentsByOrder(
    shop.id,
    order.id,
  );
  assert.equal(rows.length, 2);
  assert.equal(
    rows.reduce((s, r) => s + r.amountSatang, 0),
    15_000,
  );
  assert.equal(rows[0].shiftId, shift.id);
  assert.equal(
    await c.orderPaymentRepository.sumCashByShift(shop.id, shift.id),
    10_000,
  );

  // Retrying the same idempotency prefix does not double-charge.
  const retry = await splitUseCase().execute({
    shopId: shop.id,
    orderId: order.id,
    payments: [
      { method: "cash", amountSatang: 10_000, reference: null },
      { method: "promptpay_qr", amountSatang: 5_000, reference: "slip-1" },
    ],
    idempotencyKeyPrefix: "split-test-1",
  });
  assert.equal(retry.payments.length, 2);
  assert.equal(
    (await c.orderPaymentRepository.listActivePaymentsByOrder(shop.id, order.id))
      .length,
    2,
  );
});

test("refund: partial then full (cancels order); rejects over-refund and unpaid bills", async () => {
  const { shop } = await enableAllModules("pos-refund");
  const menu = await createMenu(shop.id, 15_000);
  const res = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [{ menuItemId: menu.id, quantity: 1 }],
    paymentMethod: "cash",
  });
  const orderId = res.order.id;

  const partial = await refundUseCase().execute({
    shopId: shop.id,
    orderId,
    amountSatang: 5_000,
    reason: "ลูกค้าเปลี่ยนใจ",
    method: "cash",
  });
  assert.equal(partial.refundedTotalSatang, 5_000);
  assert.equal(partial.order.paymentStatus, "paid");
  assert.notEqual(partial.order.status, "cancelled");

  await assert.rejects(
    () =>
      refundUseCase().execute({
        shopId: shop.id,
        orderId,
        amountSatang: 10_001,
        reason: "คืนเกินยอด",
      }),
    (e: unknown) => e instanceof PosServiceError && e.code === "refund_exceeds",
  );

  const full = await refundUseCase().execute({
    shopId: shop.id,
    orderId,
    amountSatang: 10_000,
    reason: "คืนทั้งหมด",
    method: "promptpay_qr",
  });
  assert.equal(full.refundedTotalSatang, 15_000);
  assert.equal(full.order.status, "cancelled");

  // Unpaid bill cannot be refunded.
  const unpaid = await c.orderRepository.create({
    shopId: shop.id,
    paymentMethod: "cash",
    channel: "counter",
    items: [
      {
        menuItemId: menu.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: menu.name,
        unitPriceSatang: 5_000,
        quantity: 1,
        bonusPointsSnapshot: 0,
        options: [],
      },
    ],
  });
  await assert.rejects(
    () =>
      refundUseCase().execute({
        shopId: shop.id,
        orderId: unpaid.id,
        amountSatang: 1_000,
        reason: "ทดสอบ",
      }),
    (e: unknown) => e instanceof PosServiceError && e.code === "order_not_paid",
  );
});

test("shift variance: opening 500 + cash 1200 - refund 200 = expected 1500; counted 1450 -> variance -50", async () => {
  const { shop, ownerId } = await enableAllModules("pos-shift-variance");
  const menu = await createMenu(shop.id, 120_000);
  const shift = await openShiftUseCase().execute({
    shopId: shop.id,
    openingFloatSatang: 50_000,
    openedBy: ownerId,
  });

  const sale = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [{ menuItemId: menu.id, quantity: 1 }],
    paymentMethod: "cash",
    performedBy: ownerId,
  });
  assert.equal(sale.order.shiftId, shift.id);
  assert.equal(sale.order.totalSatang, 120_000);

  await refundUseCase().execute({
    shopId: shop.id,
    orderId: sale.order.id,
    amountSatang: 20_000,
    reason: "คืนบางส่วน",
    method: "cash",
    performedBy: ownerId,
  });

  const overview = await new GetShiftOverviewUseCase(
    c.posShiftRepository,
    c.orderPaymentRepository,
  ).execute(shop.id);
  assert.equal(overview.current?.cashInSatang, 120_000);
  assert.equal(overview.current?.cashRefundSatang, 20_000);
  assert.equal(overview.current?.expectedCashSatang, 150_000);

  const closed = await closeShiftUseCase().execute({
    shopId: shop.id,
    countedCashSatang: 145_000,
    closedBy: ownerId,
    note: "ปิดรอบเย็น",
  });
  assert.equal(closed.expectedCashSatang, 150_000);
  assert.equal(closed.countedCashSatang, 145_000);
  assert.equal(closed.varianceSatang, -5_000);
  assert.equal(closed.shift.status, "closed");
  assert.equal(closed.shift.varianceSatang, -5_000);


});

test("close shift is blocked by unpaid bills in the shift and by active rental sessions", async () => {
  const { shop } = await enableAllModules("pos-shift-block");
  const menu = await createMenu(shop.id, 10_000);
  const shift = await openShiftUseCase().execute({
    shopId: shop.id,
    openingFloatSatang: 0,
  });

  // Open unpaid bill linked to this shift.
  const unpaid = await c.orderRepository.create({
    shopId: shop.id,
    paymentMethod: "cash",
    channel: "counter",
    shiftId: shift.id,
    items: [
      {
        menuItemId: menu.id,
        lineKind: "menu",
        refId: null,
        metadata: null,
        nameSnapshot: menu.name,
        unitPriceSatang: 10_000,
        quantity: 1,
        bonusPointsSnapshot: 0,
        options: [],
      },
    ],
  });
  await assert.rejects(
    () =>
      closeShiftUseCase().execute({
        shopId: shop.id,
        countedCashSatang: 0,
      }),
    (e: unknown) => e instanceof ShiftServiceError && e.code === "open_bills",
  );

  // Pay the bill → now an active rental blocks closing.
  await splitUseCase().execute({
    shopId: shop.id,
    orderId: unpaid.id,
    payments: [{ method: "cash", amountSatang: 10_000 }],
  });
  const resource = await new CreateRentalResourceUseCase(
    c.shopRepository,
    c.rentalRepository,
  ).execute({
    shopId: shop.id,
    name: "PS5 เครื่อง 2",
    hourlyRateSatang: 10_000,
    billingUnitMinutes: 60,
    minimumMinutes: 60,
    graceMinutes: 0,
  });
  await startRental(shop.id, resource.id, new Date());
  await assert.rejects(
    () =>
      closeShiftUseCase().execute({
        shopId: shop.id,
        countedCashSatang: 10_000,
      }),
    (e: unknown) => e instanceof ShiftServiceError && e.code === "active_rentals",
  );
});

test("daily report: splits by sale_type, line_kind, payment method + refunds/cash", async () => {
  const { shop } = await enableAllModules("pos-daily-report");
  const now = new Date();
  const menu = await createMenu(shop.id, 5_000);
  const product = await createProduct(shop.id, 1_000);

  const mixed = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [
      { menuItemId: menu.id, quantity: 1 },
      { productId: product.id, quantity: 2 },
    ],
    paymentMethod: "cash",
    now,
  });
  assert.equal(mixed.order.saleType, "mixed");

  const retail = await checkoutUseCase().execute({
    shopId: shop.id,
    cart: [{ productId: product.id, quantity: 1 }],
    paymentMethod: "promptpay_qr",
    now,
  });
  assert.equal(retail.order.saleType, "retail");

  await refundUseCase().execute({
    shopId: shop.id,
    orderId: mixed.order.id,
    amountSatang: 2_000,
    reason: "คืนน้ำ",
    method: "cash",
    now,
  });

  const report = await new GetDailyReportUseCase(
    c.orderRepository,
    c.orderPaymentRepository,
    c.posShiftRepository,
  ).execute({
    shopId: shop.id,
    date: creditDayOf(now, "00:00"),
    now,
  });

  assert.equal(report.orderCount, 2);
  assert.equal(report.paidOrders, 2);
  assert.equal(report.grossSalesSatang, 5_000 + 2_000 + 1_000);
  assert.equal(report.refundsSatang, 2_000);
  assert.equal(report.netSalesSatang, 6_000);
  const saleTypes = Object.fromEntries(
    report.bySaleType.map((r) => [r.saleType, r.revenueSatang]),
  );
  assert.equal(saleTypes.mixed, 7_000);
  assert.equal(saleTypes.retail, 1_000);
  const lineKinds = Object.fromEntries(
    report.byLineKind.map((r) => [r.lineKind, r.quantity]),
  );
  assert.equal(lineKinds.menu, 1);
  assert.equal(lineKinds.product, 3);
  const methods = Object.fromEntries(
    report.byPaymentMethod.map((r) => [r.method, r.amountSatang]),
  );
  assert.equal(methods.cash, 7_000);
  assert.equal(methods.promptpay_qr, 1_000);
  assert.equal(report.refunds.length, 1);
  assert.equal(report.cashRefundSatang, 2_000);
  assert.equal(report.netCashSatang, 5_000);
});
