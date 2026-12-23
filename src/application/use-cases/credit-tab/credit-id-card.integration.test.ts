import { before, test } from "node:test";
import assert from "node:assert/strict";

import {
  createMemoryStorage,
  migrateTestDb,
  seedShop,
  TEST_PNG_BYTES,
} from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import { CREDIT_ID_CARD_CONSENT_VERSION } from "@/src/domain/services/credit-id-card";
import {
  OpenCreditAccountUseCase,
  RemoveCreditIdCardUseCase,
  UploadCreditIdCardUseCase,
} from "./CreditAccountUseCases";

before(async () => {
  await migrateTestDb();
});

async function customerFor(slug: string) {
  const { shop, ownerId } = await seedShop(slug);
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0812340000",
    "ลูกหนี้ทดสอบ",
  );
  return { shop, ownerId, customer };
}

function open(
  shopId: string,
  customerId: string,
  ownerId: string,
  storage: ISlipStorage,
  extra: { consent?: boolean; contentType?: string; bytes?: Uint8Array } = {},
) {
  return new OpenCreditAccountUseCase(
    container.customerRepository,
    container.customerCreditRepository,
    storage,
  ).execute({
    shopId,
    customerId,
    creditLimitSatang: 100_000,
    dueDays: 7,
    openedBy: ownerId,
    idCard: {
      contentType: extra.contentType ?? "image/png",
      bytes: extra.bytes ?? TEST_PNG_BYTES,
    },
    idCardConsent: extra.consent ?? true,
  });
}

test("opening an account requires explicit consent and a real image", async () => {
  const { shop, ownerId, customer } = await customerFor("idcard-invalid");
  const storage = createMemoryStorage();

  await assert.rejects(
    () => open(shop.id, customer.id, ownerId, storage, { consent: false }),
    /ยินยอม/,
  );
  await assert.rejects(
    () =>
      open(shop.id, customer.id, ownerId, storage, {
        contentType: "image/jpeg",
        bytes: new TextEncoder().encode("<script>alert(1)</script>"),
      }),
    /ไม่ใช่รูปภาพ/,
  );
  await assert.rejects(
    () =>
      open(shop.id, customer.id, ownerId, storage, {
        contentType: "application/pdf",
        bytes: TEST_PNG_BYTES,
      }),
    /รองรับเฉพาะรูปภาพ/,
  );

  assert.equal(
    await container.customerCreditRepository.findAccount(shop.id, customer.id),
    null,
  );
  assert.deepEqual(await storage.list("credit-ids/"), []);
});

test("opening stores the ID-card photo privately with consent metadata", async () => {
  const { shop, ownerId, customer } = await customerFor("idcard-open");
  const storage = createMemoryStorage();
  const account = await open(shop.id, customer.id, ownerId, storage);

  assert.ok(account.idCardPhotoKey);
  assert.ok(
    account.idCardPhotoKey.startsWith(`credit-ids/${shop.id}/${customer.id}-`),
  );
  assert.ok(account.idCardPhotoKey.endsWith(".png"));
  assert.equal(account.idCardPhotoUploadedBy, ownerId);
  assert.ok(account.idCardPhotoUploadedAt);
  assert.ok(account.idCardConsentAt);
  assert.equal(
    account.idCardConsentVersion,
    CREDIT_ID_CARD_CONSENT_VERSION,
  );

  const blob = await storage.read(account.idCardPhotoKey!);
  assert.ok(blob);
  assert.deepEqual(blob!.bytes, TEST_PNG_BYTES);
  assert.equal(blob!.contentType, "image/png");
});

test("replace swaps the blob (old deleted) and remove clears photo + consent", async () => {
  const { shop, ownerId, customer } = await customerFor("idcard-replace");
  const storage = createMemoryStorage();
  const opened = await open(shop.id, customer.id, ownerId, storage);
  const oldKey = opened.idCardPhotoKey!;

  const upload = new UploadCreditIdCardUseCase(
    container.customerCreditRepository,
    storage,
  );
  await assert.rejects(
    () =>
      upload.execute({
        shopId: shop.id,
        customerId: customer.id,
        idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
        idCardConsent: false,
        uploadedBy: ownerId,
      }),
    /ยินยอม/,
  );

  const replaced = await upload.execute({
    shopId: shop.id,
    customerId: customer.id,
    idCard: { contentType: "image/png", bytes: TEST_PNG_BYTES },
    idCardConsent: true,
    uploadedBy: ownerId,
  });
  assert.equal(replaced.replaced, true);
  const newKey = replaced.account.idCardPhotoKey!;
  assert.notEqual(newKey, oldKey);
  assert.ok(newKey.startsWith(`credit-ids/${shop.id}/${customer.id}-`));
  assert.equal(await storage.read(oldKey), null);
  assert.ok(await storage.read(newKey));
  assert.equal((await storage.list("credit-ids/")).length, 1);

  const removed = await new RemoveCreditIdCardUseCase(
    container.customerCreditRepository,
    storage,
  ).execute(shop.id, customer.id);
  assert.equal(removed.removed, true);
  assert.equal(removed.account.idCardPhotoKey, null);
  assert.equal(removed.account.idCardPhotoUploadedAt, null);
  assert.equal(removed.account.idCardPhotoUploadedBy, null);
  assert.equal(removed.account.idCardConsentAt, null);
  assert.equal(removed.account.idCardConsentVersion, null);
  assert.equal(await storage.read(newKey), null);
  assert.deepEqual(await storage.list("credit-ids/"), []);
});
