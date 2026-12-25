import { before, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { OpenCreditAccountUseCase } from "@/src/application/use-cases/credit-tab/CreditAccountUseCases";
import { SetPrintPricingUseCase } from "./SetPrintPricingUseCase";
import { PrintServiceError } from "./print-member";
import {
  CreateKioskPrintJobUseCase,
  PreviewKioskPrintQuoteUseCase,
  RequestKioskPrintUploadUrlsUseCase,
} from "./KioskPrintUseCases";

const storage = createMemoryStorage();

async function printShop(slug: string, enabled = true) {
  const seeded = await seedShop(slug);
  if (enabled) {
    await container.shopRepository.updateSettings(seeded.shop.id, {
      printEnabled: true,
    });
  }
  return seeded;
}

async function uploads(shopId: string) {
  const targets = await new RequestKioskPrintUploadUrlsUseCase(
    container.shopRepository,
    storage,
  ).execute({
    shopId,
    files: [
      { fileName: "doc.pdf", contentType: "application/pdf", sizeBytes: 1024 },
    ],
  });
  return targets;
}

function kioskJob() {
  return new CreateKioskPrintJobUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    container.printJobRepository,
    container.printFileRepository,
    container.printPricingRepository,
    storage,
    container.customerCreditRepository,
  );
}

describe("kiosk print use cases", () => {
  before(async () => {
    await migrateTestDb();
  });

  it("issues upload targets under the reserved kiosk owner and gates on module effectiveness", async () => {
    const { shop } = await printShop("kiosk-print-upload");
    const targets = await uploads(shop.id);
    assert.equal(targets.length, 1);
    assert.ok(targets[0].storageKey.startsWith(`print/${shop.id}/kiosk/`));
    assert.ok(targets[0].uploadUrl.startsWith("/api/print-upload/"));

    const disabled = await printShop("kiosk-print-disabled", false);
    await assert.rejects(
      () => uploads(disabled.shop.id),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "print_disabled",
    );

    await container.shopRepository.setPrintAllowedByAdmin(shop.id, false);
    await assert.rejects(
      () => uploads(shop.id),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "print_disabled",
    );
  });

  it("prices kiosk quotes from DB pricing and rejects another shop's keys", async () => {
    const { shop } = await printShop("kiosk-print-quote");
    const { shop: other } = await printShop("kiosk-print-quote-other");
    await new SetPrintPricingUseCase(container.printPricingRepository).execute({
      shopId: shop.id,
      bwPriceSatangPerPage: 200,
      colorPriceSatangPerPage: 500,
      a3SurchargeSatang: 0,
      a5SurchargeSatang: 0,
      letterSurchargeSatang: 0,
      doubleSidedDiscountPercent: 0,
      minimumChargeSatang: 0,
    });
    const [target] = await uploads(shop.id);
    const [foreign] = await uploads(other.id);
    const previewer = new PreviewKioskPrintQuoteUseCase(
      container.shopRepository,
      container.printPricingRepository,
      storage,
    );

    const quote = await previewer.execute({
      shopId: shop.id,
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
    assert.equal(quote.pageCount, 2);
    assert.equal(quote.quote.totalSatang, 400);

    await assert.rejects(
      () =>
        previewer.execute({
          shopId: shop.id,
          files: [
            {
              storageKey: foreign.storageKey,
              contentType: "application/pdf",
              fileName: "foreign.pdf",
              sizeBytes: 1024,
            },
          ],
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          pageCount: 1,
        }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "forbidden",
    );
  });

  it("creates a walk-in kiosk print job with server-computed price", async () => {
    const { shop } = await printShop("kiosk-print-job");
    const [target] = await uploads(shop.id);
    const job = await kioskJob().execute({
      shopId: shop.id,
      customerName: "ลูกค้าหน้าร้าน",
      customerPhone: "0812345678",
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      pageCount: 2,
      paymentMethod: "cash",
      files: [
        {
          storageKey: target.storageKey,
          fileName: "doc.pdf",
          sizeBytes: 1024,
          contentType: "application/pdf",
        },
      ],
    });
    assert.equal(job.customerName, "ลูกค้าหน้าร้าน");
    assert.equal(job.shopId, shop.id);
    assert.equal(job.pageCount, 2);
    assert.ok(job.priceSatang > 0);
    assert.equal(job.files.length, 1);
    assert.equal(job.files[0].storageKey, target.storageKey);
    assert.equal(job.paymentStatus, "unpaid");

    await assert.rejects(
      () =>
        kioskJob().execute({
          shopId: shop.id,
          customerName: "   ",
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          pageCount: 1,
          paymentMethod: "cash",
          files: [
            {
              storageKey: target.storageKey,
              fileName: "doc.pdf",
              sizeBytes: 1024,
              contentType: "application/pdf",
            },
          ],
        }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "invalid_input",
    );
  });

  it("tab is only allowed for a bound member with an eligible credit line", async () => {
    const { shop, ownerId } = await printShop("kiosk-print-tab");
    const [target] = await uploads(shop.id);
    const customer = await container.customerRepository.findOrCreate(
      shop.id,
      "0899999999",
      "สมาชิกเครดิต",
    );
    const { token } = await container.customerDeviceRepository.create(
      customer.id,
    );
    const input = {
      shopId: shop.id,
      copies: 1,
      colorMode: "bw" as const,
      paperSize: "A4" as const,
      sided: "single" as const,
      pageCount: 1,
      paymentMethod: "tab" as const,
      files: [
        {
          storageKey: target.storageKey,
          fileName: "doc.pdf",
          sizeBytes: 1024,
          contentType: "application/pdf",
        },
      ],
    };

    await assert.rejects(
      () => kioskJob().execute({ ...input, memberToken: null }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "tab_denied",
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

    const job = await kioskJob().execute({ ...input, memberToken: token });
    assert.equal(job.customerId, customer.id);
    assert.equal(job.paymentMethod, "tab");
    assert.equal(job.customerName, "สมาชิกเครดิต");
  });
});
