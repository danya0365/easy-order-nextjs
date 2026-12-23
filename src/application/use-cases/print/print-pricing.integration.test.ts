import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { and, eq } from "drizzle-orm";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { db, schema } from "@/src/infrastructure/db/client";
import type {
  ISlipStorage,
  SaveObjectInput,
  SaveSlipInput,
  StoredObject,
} from "@/src/application/services/ISlipStorage";
import { RequestPrintUploadUrlsUseCase } from "./RequestPrintUploadUrlsUseCase";
import { CreatePrintJobUseCase } from "./CreatePrintJobUseCase";
import { PreviewPrintQuoteUseCase } from "./PreviewPrintQuoteUseCase";
import { SetPrintPricingUseCase, GetPrintPricingUseCase } from "./SetPrintPricingUseCase";
import { MarkPrintJobPaidUseCase } from "./MarkPrintJobPaidUseCase";
import { AdjustPrintPageCountUseCase } from "./AdjustPrintPageCountUseCase";
import { CreateWalkInPrintJobUseCase } from "./CreateWalkInPrintJobUseCase";
import { GetPrintPaymentInfoUseCase } from "./GetPrintPaymentInfoUseCase";
import { UpdatePrintJobStatusUseCase } from "./UpdatePrintJobStatusUseCase";
import { PrintServiceError } from "./print-member";

class FakeStorage implements ISlipStorage {
  saved = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async save(input: SaveSlipInput) {
    void input;
    return { url: "slip.png" };
  }
  async saveObject(input: SaveObjectInput) {
    this.saved.set(input.key, {
      bytes: input.bytes,
      contentType: input.contentType,
    });
    return { url: input.key };
  }
  async read(key: string) {
    return this.saved.get(key) ?? null;
  }
  async delete(key: string) {
    this.saved.delete(key);
  }
  async list(prefix: string): Promise<StoredObject[]> {
    return [...this.saved.keys()]
      .filter((k) => k.startsWith(prefix))
      .map((key) => ({ key, lastModified: new Date() }));
  }
}

const storage = new FakeStorage();
const enc = (s: string) => new TextEncoder().encode(s);

const PDF_TWO_PAGES = enc(
  "%PDF-1.4\n1 0 obj << /Type /Pages /Count 2 >> endobj\n" +
    "2 0 obj << /Type /Page /Parent 1 0 R >> endobj\n" +
    "3 0 obj << /Type /Page /Parent 1 0 R >> endobj\n%%EOF",
);

async function printShop(slug: string, promptpayTarget?: string) {
  const seeded = await seedShop(slug);
  await container.shopRepository.updateSettings(seeded.shop.id, {
    printEnabled: true,
    ...(promptpayTarget ? { promptpayTarget } : {}),
  });
  return seeded;
}

async function memberFor(shopId: string, phone: string, name: string) {
  const customer = await container.customerRepository.findOrCreate(
    shopId,
    phone,
    name,
  );
  const { token } = await container.customerDeviceRepository.create(customer.id);
  return { customer, token };
}

function uploads() {
  return new RequestPrintUploadUrlsUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    storage,
  );
}

function createJob() {
  return new CreatePrintJobUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    container.printJobRepository,
    container.printFileRepository,
    container.printPricingRepository,
    storage,
    container.customerCreditRepository,
  );
}

function preview() {
  return new PreviewPrintQuoteUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    container.printPricingRepository,
    storage,
  );
}

function markPaid() {
  return new MarkPrintJobPaidUseCase(
    container.shopRepository,
    container.printJobRepository,
    container.orderRepository,
    container.printPricingRepository,
    container.customerCreditRepository,
  );
}

async function uploadFile(
  slug: string,
  token: string,
  fileName: string,
  contentType: string,
  bytes?: Uint8Array,
) {
  const [target] = await uploads().execute({
    slug,
    memberToken: token,
    files: [{ fileName, contentType, sizeBytes: bytes?.byteLength ?? 1024 }],
  });
  if (bytes) {
    await storage.saveObject({
      key: target.storageKey,
      contentType,
      bytes,
    });
  }
  return target;
}

describe("print pricing + payment", () => {
  before(async () => {
    await migrateTestDb();
  });

  it("saves per-shop pricing and validates rates", async () => {
    const a = await printShop("pricing-a");
    const b = await printShop("pricing-b");

    const defaults = await new GetPrintPricingUseCase(
      container.printPricingRepository,
    ).execute(a.shop.id);
    assert.equal(defaults.isDefault, true);
    assert.equal(defaults.rule.bwPriceSatangPerPage, 100);

    const setter = new SetPrintPricingUseCase(container.printPricingRepository);
    const saved = await setter.execute({
      shopId: a.shop.id,
      bwPriceSatangPerPage: 200,
      colorPriceSatangPerPage: 600,
      a3SurchargeSatang: 100,
      a5SurchargeSatang: 0,
      letterSurchargeSatang: 50,
      doubleSidedDiscountPercent: 20,
      minimumChargeSatang: 1000,
    });
    assert.equal(saved.bwPriceSatangPerPage, 200);

    const loaded = await new GetPrintPricingUseCase(
      container.printPricingRepository,
    ).execute(a.shop.id);
    assert.equal(loaded.isDefault, false);
    assert.equal(loaded.rule.colorPriceSatangPerPage, 600);

    // Other shop stays on defaults.
    const other = await new GetPrintPricingUseCase(
      container.printPricingRepository,
    ).execute(b.shop.id);
    assert.equal(other.isDefault, true);

    await assert.rejects(() =>
      setter.execute({
        shopId: a.shop.id,
        bwPriceSatangPerPage: -1,
        colorPriceSatangPerPage: 600,
        a3SurchargeSatang: 0,
        a5SurchargeSatang: 0,
        letterSurchargeSatang: 0,
        doubleSidedDiscountPercent: 0,
        minimumChargeSatang: 0,
      }),
    );
  });

  it("previews a quote from uploaded PDF/images using the shop's rates", async () => {
    const { shop } = await printShop("pricing-preview");
    const other = await printShop("pricing-preview-other");
    const { token } = await memberFor(shop.id, "0810000001", "Preview");
    const { token: foreignToken } = await memberFor(
      other.shop.id,
      "0810000002",
      "Foreign",
    );

    await new SetPrintPricingUseCase(container.printPricingRepository).execute({
      shopId: shop.id,
      bwPriceSatangPerPage: 200,
      colorPriceSatangPerPage: 600,
      a3SurchargeSatang: 100,
      a5SurchargeSatang: 0,
      letterSurchargeSatang: 50,
      doubleSidedDiscountPercent: 20,
      minimumChargeSatang: 1000,
    });

    const pdf = await uploadFile(
      shop.slug,
      token,
      "doc.pdf",
      "application/pdf",
      PDF_TWO_PAGES,
    );
    const previewer = preview();
    const baseInput = {
      slug: shop.slug,
      memberToken: token,
      files: [
        {
          storageKey: pdf.storageKey,
          contentType: pdf.contentType,
          fileName: pdf.fileName,
          sizeBytes: pdf.sizeBytes,
        },
      ],
      copies: 2,
      colorMode: "bw" as const,
      paperSize: "A3" as const,
      sided: "double" as const,
    };

    const q = await previewer.execute(baseInput);
    assert.equal(q.pageCount, 2);
    assert.equal(q.detectedPageCount, 2);
    assert.equal(q.manualRequired, false);
    // 2 pages × 2 copies = 4 pages → 2 billable units; base 400 + paper 200 − 80 = 520 → min 1000
    assert.equal(q.quote.billableUnits, 2);
    assert.equal(q.quote.baseSatang, 400);
    assert.equal(q.quote.paperSurchargeSatang, 200);
    assert.equal(q.quote.doubleSidedDiscountSatang, 80);
    assert.equal(q.quote.totalSatang, 1000);
    assert.equal(q.quote.minimumApplied, true);

    const override = await previewer.execute({ ...baseInput, pageCount: 10 });
    assert.equal(override.pageCount, 10);
    assert.equal(override.quote.totalSatang, 2600);

    // Image = 1 page; unknown office doc requires manual entry.
    const img = await uploadFile(shop.slug, token, "pic.png", "image/png");
    const imageQuote = await previewer.execute({
      ...baseInput,
      files: [
        {
          storageKey: img.storageKey,
          contentType: img.contentType,
          fileName: img.fileName,
          sizeBytes: img.sizeBytes,
        },
      ],
      copies: 1,
      paperSize: "A4",
      sided: "single",
    });
    assert.equal(imageQuote.pageCount, 1);

    const doc = await uploadFile(shop.slug, token, "a.docx", "application/msword");
    const unknownQuote = await previewer.execute({
      ...baseInput,
      files: [
        {
          storageKey: doc.storageKey,
          contentType: doc.contentType,
          fileName: doc.fileName,
          sizeBytes: doc.sizeBytes,
        },
      ],
    });
    assert.equal(unknownQuote.manualRequired, true);
    assert.equal(unknownQuote.pageCount, 0);
    assert.equal(unknownQuote.quote.totalSatang, 0);

    // Foreign member cannot use this shop's slug.
    await assert.rejects(
      () =>
        previewer.execute({
          ...baseInput,
          memberToken: foreignToken,
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "not_member",
    );
  });

  it("creates a job with a locked quote snapshot and payment choice", async () => {
    const { shop } = await printShop("pricing-create");
    const { customer, token } = await memberFor(shop.id, "0810000003", "Create");
    const pdf = await uploadFile(
      shop.slug,
      token,
      "doc.pdf",
      "application/pdf",
      PDF_TWO_PAGES,
    );

    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      files: [
        {
          storageKey: pdf.storageKey,
          fileName: pdf.fileName,
          sizeBytes: pdf.sizeBytes,
          contentType: pdf.contentType,
        },
      ],
    });
    assert.equal(job.pageCount, 2);
    assert.equal(job.priceSatang, 200);
    assert.equal(job.paymentStatus, "unpaid");
    assert.equal(job.paymentMethod, "cash");
    assert.ok(job.quoteLockedAt);
    assert.equal(job.orderId, null);

    // PromptPay requires the shop to have a target configured.
    await assert.rejects(
      () =>
        createJob().execute({
          slug: shop.slug,
          memberToken: token,
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          paymentMethod: "promptpay_qr",
          files: [
            {
              storageKey: pdf.storageKey,
              fileName: pdf.fileName,
              sizeBytes: pdf.sizeBytes,
              contentType: pdf.contentType,
            },
          ],
        }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "promptpay_unavailable",
    );

    // Tab requires an eligible credit account.
    await assert.rejects(
      () =>
        createJob().execute({
          slug: shop.slug,
          memberToken: token,
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          paymentMethod: "tab",
          files: [
            {
              storageKey: pdf.storageKey,
              fileName: pdf.fileName,
              sizeBytes: pdf.sizeBytes,
              contentType: pdf.contentType,
            },
          ],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "tab_denied",
    );

    void customer;
  });

  it("marks a job paid once and creates/links one print order", async () => {
    const { shop } = await printShop("pricing-paid", "0812345678");
    const other = await printShop("pricing-paid-other");
    const { customer, token } = await memberFor(shop.id, "0810000004", "Pay");
    const { token: otherMemberToken } = await memberFor(
      shop.id,
      "0810000005",
      "OtherMember",
    );
    const pdf = await uploadFile(
      shop.slug,
      token,
      "doc.pdf",
      "application/pdf",
      PDF_TWO_PAGES,
    );

    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      paymentMethod: "promptpay_qr",
      files: [
        {
          storageKey: pdf.storageKey,
          fileName: pdf.fileName,
          sizeBytes: pdf.sizeBytes,
          contentType: pdf.contentType,
        },
      ],
    });

    // Payment info is member + ownership scoped.
    const info = new GetPrintPaymentInfoUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
    );
    const got = await info.execute({
      slug: shop.slug,
      memberToken: token,
      jobId: job.id,
    });
    assert.equal(got.job.id, job.id);
    await assert.rejects(
      () =>
        info.execute({
          slug: shop.slug,
          memberToken: otherMemberToken,
          jobId: job.id,
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );

    // Tenant scope on mark paid.
    await assert.rejects(
      () =>
        markPaid().execute({
          shopId: other.shop.id,
          jobId: job.id,
          paymentMethod: "cash",
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );

    // Pay-before-print.
    const updater = new UpdatePrintJobStatusUseCase(
      container.shopRepository,
      container.printJobRepository,
    );
    await assert.rejects(
      () =>
        updater.execute({
          jobId: job.id,
          shopId: shop.id,
          status: "printing",
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "unpaid",
    );

    const paid = await markPaid().execute({
      shopId: shop.id,
      jobId: job.id,
      paymentMethod: "promptpay_qr",
      performedBy: null,
    });
    assert.equal(paid.paymentStatus, "paid");
    assert.equal(paid.paymentMethod, "promptpay_qr");
    assert.ok(paid.paidAt);
    assert.ok(paid.orderId);

    const order = await container.orderRepository.findById(
      shop.id,
      paid.orderId!,
    );
    assert.ok(order);
    assert.equal(order.saleType, "print");
    assert.equal(order.paymentMethod, "promptpay_qr");
    assert.equal(order.paymentStatus, "paid");
    assert.equal(order.status, "completed");
    assert.equal(order.totalSatang, 200);
    assert.equal(order.customerId, customer.id);
    assert.equal(order.items.length, 1);
    assert.equal(order.items[0].lineKind, "print");
    assert.equal(order.items[0].refId, job.id);
    assert.equal(order.items[0].unitPriceSatang, 200);
    assert.equal(order.items[0].metadata?.pages, 2);
    assert.equal(order.items[0].metadata?.priceSatang, 200);
    assert.equal(order.items[0].metadata?.colorMode, "bw");

    // Idempotent retry: same job/order, no duplicate order.
    const retried = await markPaid().execute({
      shopId: shop.id,
      jobId: job.id,
      paymentMethod: "promptpay_qr",
    });
    assert.equal(retried.orderId, paid.orderId);
    const printOrders = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.shopId, shop.id),
          eq(schema.orders.saleType, "print"),
        ),
      );
    assert.equal(printOrders.length, 1);

    // Paid job can now enter printing.
    const printing = await updater.execute({
      jobId: job.id,
      shopId: shop.id,
      status: "printing",
    });
    assert.equal(printing.status, "printing");

    // Paid jobs cannot have page count adjusted.
    await assert.rejects(
      () =>
        new AdjustPrintPageCountUseCase(
          container.shopRepository,
          container.printJobRepository,
          container.printPricingRepository,
        ).execute({ shopId: shop.id, jobId: job.id, pageCount: 3 }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "already_paid",
    );

    // Paid jobs cannot fetch a payment QR.
    await assert.rejects(
      () =>
        info.execute({
          slug: shop.slug,
          memberToken: token,
          jobId: job.id,
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "already_paid",
    );
  });

  it("charges a member's credit tab and leaves the order as an open bill", async () => {
    const { shop } = await printShop("pricing-tab");
    const { customer, token } = await memberFor(shop.id, "0810000006", "Tab");
    await container.customerCreditRepository.createAccount({
      shopId: shop.id,
      customerId: customer.id,
      creditLimitSatang: 100_000,
      dueDays: 7,
      openedBy: null,
      idCardPhotoKey: `credit-ids/${shop.id}/${customer.id}-test.png`,
      idCardPhotoUploadedAt: "2026-12-23T00:00:00.000Z",
      idCardPhotoUploadedBy: null,
      idCardConsentAt: "2026-12-23T00:00:00.000Z",
      idCardConsentVersion: "2026-12-23",
    });
    const pdf = await uploadFile(
      shop.slug,
      token,
      "doc.pdf",
      "application/pdf",
      PDF_TWO_PAGES,
    );

    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      paymentMethod: "tab",
      files: [
        {
          storageKey: pdf.storageKey,
          fileName: pdf.fileName,
          sizeBytes: pdf.sizeBytes,
          contentType: pdf.contentType,
        },
      ],
    });
    assert.equal(job.paymentMethod, "tab");

    const paid = await markPaid().execute({
      shopId: shop.id,
      jobId: job.id,
      paymentMethod: "tab",
      performedBy: null,
    });
    assert.equal(paid.paymentStatus, "paid");
    assert.ok(paid.orderId);

    const order = await container.orderRepository.findById(
      shop.id,
      paid.orderId!,
    );
    assert.ok(order);
    assert.equal(order.paymentMethod, "tab");
    assert.equal(order.paymentStatus, "unpaid");
    assert.equal(order.status, "completed");
    assert.ok(order.dueAt);

    const ledger = await container.customerCreditRepository.listLedger(
      shop.id,
      customer.id,
    );
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].kind, "charge");
    assert.equal(ledger[0].amountSatang, 200);
    assert.equal(ledger[0].orderId, order.id);

    const account = await container.customerCreditRepository.findAccount(
      shop.id,
      customer.id,
    );
    assert.equal(account?.outstandingSatang, 200);
  });

  it("adjusts page count and price before payment; walk-in flow", async () => {
    const { shop } = await printShop("pricing-adjust");
    const other = await printShop("pricing-adjust-other");
    const walkIn = new CreateWalkInPrintJobUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.printPricingRepository,
    );

    const job = await walkIn.execute({
      shopId: shop.id,
      customerName: "Walk-in",
      customerPhone: "0899999999",
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      pageCount: 1,
    });
    assert.equal(job.customerId, null);
    assert.equal(job.pageCount, 1);
    assert.equal(job.priceSatang, 100);
    assert.equal(job.paymentStatus, "unpaid");

    await assert.rejects(
      () =>
        walkIn.execute({
          shopId: shop.id,
          customerName: "No tab",
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          pageCount: 1,
          paymentMethod: "tab",
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "tab_denied",
    );

    const adjust = new AdjustPrintPageCountUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.printPricingRepository,
    );
    await assert.rejects(
      () =>
        adjust.execute({
          shopId: other.shop.id,
          jobId: job.id,
          pageCount: 4,
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );
    await assert.rejects(
      () =>
        adjust.execute({ shopId: shop.id, jobId: job.id, pageCount: 0 }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "invalid_input",
    );

    const adjusted = await adjust.execute({
      shopId: shop.id,
      jobId: job.id,
      pageCount: 4,
    });
    assert.equal(adjusted.job.pageCount, 4);
    assert.equal(adjusted.job.priceSatang, 400);
    assert.equal(adjusted.quote.totalSatang, 400);

    // Paying the walk-in job in cash creates a counter order.
    const paid = await markPaid().execute({
      shopId: shop.id,
      jobId: job.id,
      paymentMethod: "cash",
      performedBy: null,
    });
    const order = await container.orderRepository.findById(
      shop.id,
      paid.orderId!,
    );
    assert.ok(order);
    assert.equal(order.channel, "counter");
    assert.equal(order.paymentStatus, "paid");
    assert.equal(order.totalSatang, 400);

    // Disabled print module blocks walk-in creation.
    const disabled = await seedShop("pricing-disabled");
    await assert.rejects(
      () =>
        walkIn.execute({
          shopId: disabled.shop.id,
          customerName: "X",
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          pageCount: 1,
        }),
      (e: unknown) =>
        e instanceof PrintServiceError && e.code === "print_disabled",
    );
  });
});
