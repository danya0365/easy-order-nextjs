import { before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";
import { creditDayOf } from "@/src/domain/services/credit";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { UpdateRentalModuleSettingsUseCase } from "@/src/application/use-cases/rental/UpdateRentalModuleSettingsUseCase";
import { CreateRentalResourceUseCase } from "@/src/application/use-cases/rental/CreateRentalResourceUseCase";

const cookiesMap = new Map<string, string>();
const cookieStore = {
  get: (name: string) =>
    cookiesMap.has(name) ? { value: cookiesMap.get(name) } : undefined,
  set: (name: string, value: string) => {
    cookiesMap.set(name, value);
  },
  delete: (name: string) => {
    cookiesMap.delete(name);
  },
};
const headerStore = new Map<string, string>([
  ["x-forwarded-for", "203.0.113.77"],
]);

mock.module("next/headers", {
  namedExports: {
    cookies: async () => cookieStore,
    headers: async () => headerStore,
  },
});
mock.module("next/cache", { namedExports: { revalidatePath: () => {} } });
mock.module("next-intl/server", {
  namedExports: { getTranslations: async () => (key: string) => key },
});
ensurePathAliases();

type RentalActions = typeof import("./kiosk-rental-actions");
type PrintActions = typeof import("./kiosk-print-actions");
type LoadTab = typeof import("../lib/kiosk-server").loadKioskTabOption;
let rental: RentalActions;
let print: PrintActions;
let loadKioskTabOption: LoadTab;

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function activateKiosk(shopId: string): Promise<void> {
  const session = await container.kioskSessionRepository.create({
    shopId,
    expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
  });
  cookiesMap.set("eo_kiosk", session.id);
}

async function rentalShop(slug: string, enabled = true) {
  const seeded = await seedShop(slug);
  await new UpdateRentalModuleSettingsUseCase(
    container.shopRepository,
  ).execute(seeded.shop.id, { rentalEnabled: true });
  const resource = await new CreateRentalResourceUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({
    shopId: seeded.shop.id,
    name: "PS5 เครื่อง 1",
    hourlyRateSatang: 10_000,
    minimumMinutes: 60,
  });
  if (!enabled) {
    await new UpdateRentalModuleSettingsUseCase(
      container.shopRepository,
    ).execute(seeded.shop.id, { rentalEnabled: false });
  }
  const date = addDays(creditDayOf(new Date(), "00:00"), 1);
  return { ...seeded, resource, date };
}

async function printShop(slug: string, enabled = true) {
  const seeded = await seedShop(slug);
  if (enabled) {
    await container.shopRepository.updateSettings(seeded.shop.id, {
      printEnabled: true,
    });
  }
  return seeded;
}

before(async () => {
  await migrateTestDb();
  rental = await import("./kiosk-rental-actions");
  print = await import("./kiosk-print-actions");
  loadKioskTabOption = (await import("../lib/kiosk-server"))
    .loadKioskTabOption;
});

beforeEach(() => {
  cookiesMap.clear();
});

test("kiosk module actions reject requests when this device is not in kiosk mode", async () => {
  const { shop, resource, date } = await rentalShop("kiosk-mod-no-session");
  const booking = await rental.createKioskRentalBookingAction({
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "ขาจร",
    customerPhone: "0812345678",
  });
  assert.ok(booking.error);
  assert.equal(
    (await container.rentalRepository.listBookingsByShop(shop.id)).length,
    0,
  );

  const upload = await print.requestKioskPrintUploadUrlsAction({
    files: [
      { fileName: "doc.pdf", contentType: "application/pdf", sizeBytes: 1024 },
    ],
  });
  assert.ok(upload.error);
  assert.equal(upload.targets, undefined);
});

test("kiosk rental booking derives shop from kiosk session, gates module, and does not bind member cookie", async () => {
  const { shop, resource, date } = await rentalShop("kiosk-rental-act");
  await activateKiosk(shop.id);

  const res = await rental.createKioskRentalBookingAction({
    resourceId: resource.id,
    date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "ลูกค้าหน้าร้าน",
    customerPhone: "081-234-5678",
  });
  assert.equal(res.error, undefined);
  assert.equal(res.success, true);
  assert.equal(res.memberLinked, false);
  assert.equal(cookiesMap.has(`eo_member_${shop.slug}`), false);

  const bookings = await container.rentalRepository.listBookingsByShop(shop.id);
  assert.equal(bookings.length, 1);
  assert.equal(bookings[0].customerName, "ลูกค้าหน้าร้าน");
  assert.equal(bookings[0].customerPhone, "0812345678");

  const disabled = await rentalShop("kiosk-rental-disabled", false);
  await activateKiosk(disabled.shop.id);
  const denied = await rental.createKioskRentalBookingAction({
    resourceId: disabled.resource.id,
    date: disabled.date,
    time: "14:00",
    durationMinutes: 60,
    customerName: "ลูกค้าหน้าร้าน",
    customerPhone: "0812345678",
  });
  assert.ok(denied.error);
  assert.equal(
    (await container.rentalRepository.listBookingsByShop(disabled.shop.id))
      .length,
    0,
  );
});

test("kiosk print actions resolve shop from session, create walk-in jobs, and gate tab to bound member", async () => {
  const { shop } = await printShop("kiosk-print-act");
  await activateKiosk(shop.id);

  const upload = await print.requestKioskPrintUploadUrlsAction({
    files: [
      { fileName: "doc.pdf", contentType: "application/pdf", sizeBytes: 1024 },
    ],
  });
  assert.equal(upload.error, undefined);
  assert.equal(upload.targets?.length, 1);
  const target = upload.targets![0];
  assert.ok(target.storageKey.startsWith(`print/${shop.id}/kiosk/`));

  const preview = await print.previewKioskPrintQuoteAction({
    files: [
      {
        storageKey: target.storageKey,
        contentType: "application/pdf",
        fileName: "doc.pdf",
        sizeBytes: 1024,
      },
    ],
    copies: 1,
    colorMode: "bw",
    paperSize: "A4",
    sided: "single",
    pageCount: 2,
  });
  assert.equal(preview.error, undefined);
  assert.equal(preview.result?.pageCount, 2);
  assert.ok((preview.result?.quote.totalSatang ?? 0) > 0);

  const file = {
    storageKey: target.storageKey,
    fileName: "doc.pdf",
    sizeBytes: 1024,
    contentType: "application/pdf",
  };
  const created = await print.createKioskPrintJobAction({
    customerName: "ลูกค้าพิมพ์",
    customerPhone: "0812345678",
    copies: 1,
    colorMode: "bw",
    paperSize: "A4",
    sided: "single",
    pageCount: 2,
    paymentMethod: "cash",
    files: [file],
  });
  assert.equal(created.error, undefined);
  assert.ok(created.code);
  assert.ok(created.jobId);
  assert.ok((created.priceSatang ?? 0) > 0);

  // No bound member cookie → tab is denied.
  const tabDenied = await print.createKioskPrintJobAction({
    copies: 1,
    colorMode: "bw",
    paperSize: "A4",
    sided: "single",
    pageCount: 2,
    paymentMethod: "tab",
    files: [file],
  });
  assert.ok(tabDenied.error);
  assert.equal(tabDenied.code, undefined);

  const disabled = await printShop("kiosk-print-act-disabled", false);
  await activateKiosk(disabled.shop.id);
  const disabledUpload = await print.requestKioskPrintUploadUrlsAction({
    files: [
      { fileName: "doc.pdf", contentType: "application/pdf", sizeBytes: 1024 },
    ],
  });
  assert.ok(disabledUpload.error);
});

test("kiosk tab option is exposed only to a bound member of this shop with an eligible credit line", async () => {
  const { shop, ownerId } = await printShop("kiosk-tab-opt");
  const { shop: other } = await printShop("kiosk-tab-opt-other");
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0891112222",
    "สมาชิกเครดิต",
  );
  const { token } = await container.customerDeviceRepository.create(
    customer.id,
  );

  // No bound member cookie → never offer tab.
  assert.equal(await loadKioskTabOption(shop.slug, shop.id), null);

  // A member token belonging to a DIFFERENT shop is rejected.
  const otherCustomer = await container.customerRepository.findOrCreate(
    other.id,
    "0893334444",
    "สมาชิกร้านอื่น",
  );
  const { token: otherToken } = await container.customerDeviceRepository.create(
    otherCustomer.id,
  );
  cookiesMap.set(`eo_member_${shop.slug}`, otherToken);
  assert.equal(await loadKioskTabOption(shop.slug, shop.id), null);

  // Bound member without a credit account → tab still hidden.
  cookiesMap.set(`eo_member_${shop.slug}`, token);
  assert.equal(await loadKioskTabOption(shop.slug, shop.id), null);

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

  const option = await loadKioskTabOption(shop.slug, shop.id);
  assert.ok(option?.dueLabel);
});
