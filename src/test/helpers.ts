import { migrate } from "drizzle-orm/libsql/migrator";
import { db } from "@/src/infrastructure/db/client";
import { container } from "@/src/infrastructure/di/container";
import { CreateShopUseCase } from "@/src/application/use-cases/shop/CreateShopUseCase";
import type { Shop } from "@/src/domain/entities";
import type {
  ISlipStorage,
  StoredObject,
} from "@/src/application/services/ISlipStorage";

/** Minimal valid PNG magic bytes for upload-validation tests. */
export const TEST_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

/** In-memory storage for use-case tests (never touches ./uploads). */
export function createMemoryStorage(): ISlipStorage {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    async save() {
      throw new Error("unused");
    },
    async saveObject(input) {
      objects.set(input.key, {
        bytes: input.bytes,
        contentType: input.contentType,
      });
      return { url: input.key };
    },
    async read(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async list(prefix): Promise<StoredObject[]> {
      return [...objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key, lastModified: new Date() }));
    },
  };
}

/**
 * Apply all Drizzle migrations to the (in-memory, per-subprocess) test DB. Call
 * once in a `before()` hook of an integration test file. The DB url is forced to
 * ":memory:" by scripts/test.mjs, so each test FILE gets a fresh schema+data.
 */
export async function migrateTestDb(): Promise<void> {
  await migrate(db, { migrationsFolder: "drizzle" });
}

/** Onboard a real shop (shop + owner + trial sub + default branch) for tests. */
export async function seedShop(slug: string): Promise<{
  shop: Shop;
  ownerId: string;
}> {
  const { shop } = await new CreateShopUseCase(
    container.shopRepository,
    container.userRepository,
    container.subscriptionRepository,
    container.passwordHasher,
    container.branchRepository,
  ).execute({
    name: `Shop ${slug}`,
    slug,
    ownerEmail: `${slug}@test.local`,
    ownerPassword: "password123",
  });
  const owner = (await container.userRepository.listByShop(shop.id)).find(
    (u) => u.role === "shop_owner",
  )!;
  return { shop, ownerId: owner.id };
}
