import { after, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop, TEST_PNG_BYTES } from "@/src/test/helpers";
import { ensurePathAliases } from "@/src/test/ensure-path-aliases";
import { container } from "@/src/infrastructure/di/container";

let sessionToken: string | null = null;
let impersonateCookie: string | null = null;
const cookieStore = {
  get: (name: string) => {
    if (name === "es_session" && sessionToken) return { value: sessionToken };
    if (name === "es_impersonate" && impersonateCookie)
      return { value: impersonateCookie };
    return undefined;
  },
  set: () => {},
  delete: () => {},
};

mock.module("next/headers", {
  namedExports: {
    cookies: async () => cookieStore,
    headers: async () => new Map(),
  },
});
ensurePathAliases();

let GET: typeof import("./[customerId]/route").GET;
const cleanupKeys: string[] = [];

async function loginAs(userId: string): Promise<void> {
  const session = await container.sessionRepository.create({
    userId,
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    userAgent: "test",
    ip: "203.0.113.7",
  });
  sessionToken = session.id;
}

function impersonate(shopId: string, byAdminId: string): void {
  impersonateCookie = JSON.stringify({
    shopId,
    by: byAdminId,
    exp: Date.now() + 60_000,
  });
}

function get(customerId: string): Promise<Response> {
  return GET(new Request("http://localhost/api/credit-id-cards/x"), {
    params: Promise.resolve({ customerId }),
  });
}

before(async () => {
  await migrateTestDb();
  ({ GET } = await import("./[customerId]/route"));
});
beforeEach(() => {
  sessionToken = null;
  impersonateCookie = null;
});
after(async () => {
  for (const k of cleanupKeys) await container.slipStorage.delete(k);
});

async function fixture(slug: string) {
  const { shop, ownerId } = await seedShop(slug);
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0815550000",
    "ลูกหนี้",
  );
  const key = `credit-ids/${shop.id}/${customer.id}-routetest.png`;
  await container.slipStorage.saveObject({
    key,
    contentType: "image/png",
    bytes: TEST_PNG_BYTES,
  });
  cleanupKeys.push(key);
  const now = new Date().toISOString();
  await container.customerCreditRepository.createAccount({
    shopId: shop.id,
    customerId: customer.id,
    creditLimitSatang: 100_000,
    dueDays: 7,
    openedBy: ownerId,
    idCardPhotoKey: key,
    idCardPhotoUploadedAt: now,
    idCardPhotoUploadedBy: ownerId,
    idCardConsentAt: now,
    idCardConsentVersion: "2026-12-23",
  });
  return { shop, ownerId, customer, key };
}

test("unauthenticated request is rejected (401)", async () => {
  const { customer } = await fixture("idroute-anon");
  const res = await get(customer.id);
  assert.equal(res.status, 401);
});

test("owner of the shop can read the private image with no-store cache", async () => {
  const { ownerId, customer } = await fixture("idroute-owner");
  await loginAs(ownerId);
  const res = await get(customer.id);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), TEST_PNG_BYTES);
});

test("branch staff gets 403 even for their own shop's customer", async () => {
  const { shop, customer } = await fixture("idroute-staff");
  const [branch] = await container.branchRepository.listByShop(shop.id);
  const staff = await container.userRepository.create({
    email: "staff-user@test.local",
    passwordHash: "x",
    role: "branch_staff",
    shopId: shop.id,
    branchId: branch.id,
    permissions: ["pos_sell"],
  });
  await loginAs(staff.id);
  const res = await get(customer.id);
  assert.equal(res.status, 403);
});

test("another shop's owner cannot read it (404, tenant-isolated lookup)", async () => {
  const { customer } = await fixture("idroute-a");
  const other = await seedShop("idroute-b");
  await loginAs(other.ownerId);
  const res = await get(customer.id);
  assert.equal(res.status, 404);
});

test("platform_admin must impersonate the shop to read (403 without, 200 with)", async () => {
  const { shop, customer } = await fixture("idroute-admin");
  const admin = await container.userRepository.create({
    email: "admin-user@test.local",
    passwordHash: "x",
    role: "platform_admin",
  });
  await loginAs(admin.id);
  assert.equal((await get(customer.id)).status, 403);
  impersonate(shop.id, admin.id);
  assert.equal((await get(customer.id)).status, 200);
});

test("malformed customer id is a 404", async () => {
  const { ownerId } = await fixture("idroute-badid");
  await loginAs(ownerId);
  assert.equal((await get("../../etc/passwd")).status, 404);
});
