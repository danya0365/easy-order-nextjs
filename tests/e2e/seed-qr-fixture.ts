/**
 * QR credit-collection E2E fixture. Runs after migrations + production seed
 * against the throwaway `.e2e.db` so the Playwright spec has deterministic
 * staff, a customer with an open credit bill, and a zero-balance customer.
 *
 * Uses the real domain use cases so seeded rows match production invariants
 * (shop trial/branch, credit ledger charge, open bill, staff permissions).
 */
import { eq } from "drizzle-orm";

import { container } from "@/src/infrastructure/di/container";
import { db, schema } from "@/src/infrastructure/db/client";
import type {
  ISlipStorage,
  StoredObject,
} from "@/src/application/services/ISlipStorage";
import { CreateShopUseCase } from "@/src/application/use-cases/shop/CreateShopUseCase";
import { CreateStaffUseCase } from "@/src/application/use-cases/shop/CreateStaffUseCase";
import { CreateMenuCategoryUseCase } from "@/src/application/use-cases/menu/CreateMenuCategoryUseCase";
import { CreateMenuItemUseCase } from "@/src/application/use-cases/menu/CreateMenuItemUseCase";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { PlaceOrderUseCase } from "@/src/application/use-cases/order/PlaceOrderUseCase";
import { QR_FIXTURE } from "./qr-fixture-data";

// Minimal valid PNG header for the ID-card photo required by OpenCreditAccount.
const TEST_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

/** In-memory storage: the E2E fixture never needs the uploaded ID-card bytes. */
const memoryStorage: ISlipStorage = {
  async save() {
    throw new Error("unused");
  },
  async saveObject(input) {
    return { url: input.key };
  },
  async read() {
    return null;
  },
  async delete() {},
  async list(): Promise<StoredObject[]> {
    return [];
  },
};

async function main() {
  const { shop, branch } = await new CreateShopUseCase(
    container.shopRepository,
    container.userRepository,
    container.subscriptionRepository,
    container.passwordHasher,
    container.branchRepository,
  ).execute({
    name: QR_FIXTURE.shopName,
    slug: QR_FIXTURE.shopSlug,
    ownerEmail: QR_FIXTURE.ownerEmail,
    ownerPassword: QR_FIXTURE.password,
  });

  const owner = (await container.userRepository.listByShop(shop.id)).find(
    (u) => u.role === "shop_owner",
  );
  if (!owner) throw new Error("QR fixture: owner missing after shop creation");

  const createStaff = new CreateStaffUseCase(
    container.userRepository,
    container.branchRepository,
    container.passwordHasher,
  );
  await createStaff.execute({
    shopId: shop.id,
    branchId: branch.id,
    email: QR_FIXTURE.collectorEmail,
    password: QR_FIXTURE.password,
    permissions: ["credit_collect"],
  });
  await createStaff.execute({
    shopId: shop.id,
    branchId: branch.id,
    email: QR_FIXTURE.cashierEmail,
    password: QR_FIXTURE.password,
    permissions: ["pos_sell"],
  });

  const category = await new CreateMenuCategoryUseCase(
    container.menuCategoryRepository,
  ).execute(shop.id, "อาหาร");
  const menuItem = await new CreateMenuItemUseCase(
    container.menuItemRepository,
    container.menuCategoryRepository,
  ).execute({
    shopId: shop.id,
    categoryId: category.id,
    name: "ข้าวผัด QR E2E",
    priceSatang: QR_FIXTURE.billAmountSatang,
  });

  const openCredit = new OpenCreditAccountUseCase(
    container.customerRepository,
    container.customerCreditRepository,
    memoryStorage,
  );
  const setPublicCode = async (customerId: string, publicCode: string) => {
    await db
      .update(schema.customers)
      .set({ publicCode, updatedAt: new Date().toISOString() })
      .where(eq(schema.customers.id, customerId));
  };

  const billCustomer = await container.customerRepository.findOrCreate(
    shop.id,
    QR_FIXTURE.billCustomer.phone,
    QR_FIXTURE.billCustomer.name,
  );
  await setPublicCode(billCustomer.id, QR_FIXTURE.billCustomer.code);
  await openCredit.execute({
    shopId: shop.id,
    customerId: billCustomer.id,
    creditLimitSatang: 50_000,
    dueDays: 7,
    openedBy: owner.id,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
  });

  const zeroCustomer = await container.customerRepository.findOrCreate(
    shop.id,
    QR_FIXTURE.zeroCustomer.phone,
    QR_FIXTURE.zeroCustomer.name,
  );
  await setPublicCode(zeroCustomer.id, QR_FIXTURE.zeroCustomer.code);
  await openCredit.execute({
    shopId: shop.id,
    customerId: zeroCustomer.id,
    creditLimitSatang: 20_000,
    dueDays: 7,
    openedBy: owner.id,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
  });

  await new PlaceOrderUseCase(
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
    customerPhone: billCustomer.phone,
    customerName: billCustomer.displayName ?? QR_FIXTURE.billCustomer.name,
    performedBy: owner.id,
    channel: "counter",
    cart: [{ menuItemId: menuItem.id, quantity: 1 }],
  });

  console.log(
    `e2e: QR fixture ready (${QR_FIXTURE.shopSlug}, bill ฿${QR_FIXTURE.billAmountSatang / 100})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
