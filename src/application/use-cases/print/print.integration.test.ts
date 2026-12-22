import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import { db, schema } from "@/src/infrastructure/db/client";
import type { ISlipStorage, SaveObjectInput, SaveSlipInput, StoredObject } from "@/src/application/services/ISlipStorage";
import { RequestPrintUploadUrlsUseCase } from "./RequestPrintUploadUrlsUseCase";
import { CreatePrintJobUseCase } from "./CreatePrintJobUseCase";
import { GetMyPrintJobsUseCase } from "./GetMyPrintJobsUseCase";
import { GetPrintJobByCodeUseCase } from "./GetPrintJobByCodeUseCase";
import { ListShopPrintJobsUseCase } from "./ListShopPrintJobsUseCase";
import { UpdatePrintJobStatusUseCase } from "./UpdatePrintJobStatusUseCase";
import { GetPrintFileUseCase } from "./GetPrintFileUseCase";
import { MarkPrintJobPaidUseCase } from "./MarkPrintJobPaidUseCase";
import { PrintServiceError } from "./print-member";
import { ResolveStaticJoinGateUseCase } from "@/src/application/use-cases/member/ResolveStaticJoinGateUseCase";

class FakeStorage implements ISlipStorage {
  saved: SaveObjectInput[] = [];
  async save(input: SaveSlipInput) {
    void input;
    return { url: "slip.png" };
  }
  async saveObject(input: SaveObjectInput) {
    this.saved.push(input);
    return { url: input.key };
  }
  async read(url: string) {
    const hit = this.saved.find((s) => s.key === url);
    return hit
      ? { bytes: hit.bytes, contentType: hit.contentType }
      : null;
  }
  async delete() {}
  async list(prefix: string): Promise<StoredObject[]> {
    void prefix;
    return [];
  }
}

const storage = new FakeStorage();

async function printShop(slug: string, enabled = true) {
  const seeded = await seedShop(slug);
  if (enabled) {
    await container.shopRepository.updateSettings(seeded.shop.id, {
      printEnabled: true,
    });
  }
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
  );
}

const PDF = (name = "doc.pdf") => ({
  fileName: name,
  contentType: "application/pdf",
  sizeBytes: 1024,
});

describe("print service", () => {
  before(async () => {
    await migrateTestDb();
  });

  it("requires the print module effective + a bound member", async () => {
    const { shop } = await printShop("print-gate", false);
    const { token } = await memberFor(shop.id, "0811111111", "A");

    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: [PDF()],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "print_disabled",
    );

    await container.shopRepository.updateSettings(shop.id, { printEnabled: true });
    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: null,
          files: [PDF()],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "not_member",
    );

    // Admin deny overrides shop enabled.
    await container.shopRepository.setPrintAllowedByAdmin(shop.id, false);
    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: [PDF()],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "print_disabled",
    );
  });

  it("upload URLs are shop/customer scoped and validate files", async () => {
    const { shop } = await printShop("print-upload");
    const { customer, token } = await memberFor(
      shop.id,
      "0822222222",
      "B",
    );

    const targets = await uploads().execute({
      slug: shop.slug,
      memberToken: token,
      files: [PDF("a.pdf"), { ...PDF("b.png"), contentType: "image/png" }],
    });
    assert.equal(targets.length, 2);
    for (const t of targets) {
      assert.ok(t.storageKey.startsWith(`print/${shop.id}/${customer.id}/`));
      assert.ok(t.uploadUrl.startsWith("/api/print-upload/"));
    }

    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: [],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "invalid_files",
    );
    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: [{ ...PDF("x.exe"), contentType: "application/x-msdownload" }],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "file_type",
    );
    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: [{ ...PDF("big.pdf"), sizeBytes: 51 * 1024 * 1024 }],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "file_size",
    );
    await assert.rejects(
      () =>
        uploads().execute({
          slug: shop.slug,
          memberToken: token,
          files: Array.from({ length: 21 }, (_, i) => PDF(`f${i}.pdf`)),
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "too_many_files",
    );
  });

  it("creates jobs, verifies keys, and enforces member/tenant isolation", async () => {
    const { shop } = await printShop("print-create");
    const other = await printShop("print-create-other");
    const { customer, token } = await memberFor(shop.id, "0833333333", "C");
    const otherMember = await memberFor(shop.id, "0844444444", "D");
    const { token: foreignToken } = await memberFor(
      other.shop.id,
      "0855555555",
      "E",
    );

    const targets = await uploads().execute({
      slug: shop.slug,
      memberToken: token,
      files: [PDF()],
    });

    // Key must belong to this shop+customer.
    await assert.rejects(
      () =>
        createJob().execute({
          slug: shop.slug,
          memberToken: token,
          copies: 1,
          colorMode: "bw",
          paperSize: "A4",
          sided: "single",
          files: [
            {
              storageKey: `print/${shop.id}/${otherMember.customer.id}/x/0-a.pdf`,
              fileName: "a.pdf",
              sizeBytes: 1024,
              contentType: "application/pdf",
            },
          ],
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );

    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 5000,
      colorMode: "color",
      paperSize: "A3",
      sided: "double",
      note: " staple ",
      files: [
        {
          storageKey: targets[0].storageKey,
          fileName: targets[0].fileName,
          sizeBytes: 1024,
          contentType: targets[0].contentType,
        },
      ],
    });
    assert.equal(job.shopId, shop.id);
    assert.equal(job.customerId, customer.id);
    assert.equal(job.copies, 999);
    assert.equal(job.customerName, "C");
    assert.equal(job.customerPhone, "0833333333");
    assert.equal(job.note, "staple");
    assert.match(job.code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(job.files.length, 1);

    // Same member sees it; another member of same shop does not.
    const mine = await new GetMyPrintJobsUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
    ).execute({ slug: shop.slug, memberToken: token });
    assert.equal(mine.jobs.length, 1);
    assert.equal(mine.jobs[0].id, job.id);

    await assert.rejects(
      () =>
        new GetPrintJobByCodeUseCase(
          container.shopRepository,
          container.customerDeviceRepository,
          container.printJobRepository,
        ).execute({
          slug: shop.slug,
          memberToken: otherMember.token,
          code: job.code,
        }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "not_found",
    );

    // Foreign shop's member can't use this shop's slug.
    await assert.rejects(
      () =>
        new GetMyPrintJobsUseCase(
          container.shopRepository,
          container.customerDeviceRepository,
          container.printJobRepository,
        ).execute({ slug: shop.slug, memberToken: foreignToken }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "not_member",
    );

    // Shop list is tenant-scoped.
    const listA = await new ListShopPrintJobsUseCase(
      container.shopRepository,
      container.printJobRepository,
    ).execute(shop.id);
    assert.equal(listA.length, 1);
    const listB = await new ListShopPrintJobsUseCase(
      container.shopRepository,
      container.printJobRepository,
    ).execute(other.shop.id);
    assert.equal(listB.length, 0);
  });

  it("blocks blocked customers", async () => {
    const { shop } = await printShop("print-blocked");
    const { customer, token } = await memberFor(shop.id, "0866666666", "F");
    await db
      .update(schema.customers)
      .set({ blockedAt: new Date().toISOString() })
      .where(eq(schema.customers.id, customer.id));
    await assert.rejects(
      () =>
        uploads().execute({ slug: shop.slug, memberToken: token, files: [PDF()] }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "blocked",
    );
  });

  it("enforces status state machine + shop scope", async () => {
    const { shop } = await printShop("print-status");
    const other = await printShop("print-status-other");
    const { token } = await memberFor(shop.id, "0877777777", "G");
    const [t] = await uploads().execute({
      slug: shop.slug,
      memberToken: token,
      files: [PDF()],
    });
    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      pageCount: 1,
      files: [
        {
          storageKey: t.storageKey,
          fileName: t.fileName,
          sizeBytes: 1024,
          contentType: t.contentType,
        },
      ],
    });
    const update = new UpdatePrintJobStatusUseCase(
      container.shopRepository,
      container.printJobRepository,
    );

    await assert.rejects(
      () => update.execute({ jobId: job.id, shopId: other.shop.id, status: "printing" }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );
    await assert.rejects(
      () => update.execute({ jobId: job.id, shopId: shop.id, status: "ready" }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "invalid_transition",
    );
    // Pay-before-print: unpaid jobs cannot start printing.
    await assert.rejects(
      () => update.execute({ jobId: job.id, shopId: shop.id, status: "printing" }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "unpaid",
    );
    await new MarkPrintJobPaidUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.orderRepository,
      container.printPricingRepository,
    ).execute({
      shopId: shop.id,
      jobId: job.id,
      paymentMethod: "cash",
      performedBy: null,
    });
    await update.execute({ jobId: job.id, shopId: shop.id, status: "printing" });
    await update.execute({ jobId: job.id, shopId: shop.id, status: "ready" });
    const done = await update.execute({
      jobId: job.id,
      shopId: shop.id,
      status: "completed",
    });
    assert.equal(done.status, "completed");
    await assert.rejects(
      () => update.execute({ jobId: job.id, shopId: shop.id, status: "printing" }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "invalid_transition",
    );
  });

  it("authorizes print file downloads (staff / owning member / admin only)", async () => {
    const { shop, ownerId } = await printShop("print-download");
    const other = await printShop("print-download-other");
    const { token } = await memberFor(shop.id, "0888888888", "H");
    const { token: otherMemberToken } = await memberFor(shop.id, "0899999999", "I");
    const [t] = await uploads().execute({
      slug: shop.slug,
      memberToken: token,
      files: [PDF()],
    });
    const job = await createJob().execute({
      slug: shop.slug,
      memberToken: token,
      copies: 1,
      colorMode: "bw",
      paperSize: "A4",
      sided: "single",
      files: [
        {
          storageKey: t.storageKey,
          fileName: t.fileName,
          sizeBytes: 1024,
          contentType: t.contentType,
        },
      ],
    });
    const fileId = job.files[0].id;
    const getter = new GetPrintFileUseCase(
      container.printFileRepository,
      container.printJobRepository,
      container.customerDeviceRepository,
    );

    assert.equal(
      (await getter.execute(fileId, { user: { role: "shop_owner", shopId: shop.id } })).id,
      fileId,
    );
    assert.equal(
      (await getter.execute(fileId, { user: { role: "platform_admin", shopId: null } })).id,
      fileId,
    );
    assert.equal(
      (await getter.execute(fileId, { memberTokens: [{ token }] })).id,
      fileId,
    );
    await assert.rejects(
      () => getter.execute(fileId, { user: { role: "shop_owner", shopId: other.shop.id } }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );
    await assert.rejects(
      () => getter.execute(fileId, { memberTokens: [{ token: otherMemberToken }] }),
      (e: unknown) => e instanceof PrintServiceError && e.code === "forbidden",
    );
    void ownerId;
  });

  it("static join works for a print-only shop (online ordering off)", async () => {
    const { shop } = await seedShop("print-only-join");
    const k = (await container.shopRepository.getStaticJoinToken(shop.id))!;
    const gate = new ResolveStaticJoinGateUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
    );
    const off = await gate.execute(shop.slug, null, k);
    assert.equal(off.kind, "ordering_off");

    await container.shopRepository.updateSettings(shop.id, { printEnabled: true });
    const on = await gate.execute(shop.slug, null, k);
    assert.equal(on.kind, "needs_register");
  });
});
