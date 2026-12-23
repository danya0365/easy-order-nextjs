import "server-only";

import { and, asc, eq, isNull } from "drizzle-orm";
import { generateStaticJoinToken } from "@/src/domain/services/static-join-guard";
import { db, schema } from "@/src/infrastructure/db/client";
import type { Shop } from "@/src/domain/entities";
import { toCustomerLinkMode } from "@/src/domain/entities";
import type {
  CreateShopInput,
  IShopRepository,
  UpdateShopSettingsInput,
} from "@/src/application/repositories/IShopRepository";
import type { ShopStatus } from "@/src/domain/entities";

type Row = typeof schema.shops.$inferSelect;

function toShop(r: Row): Shop {
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    status: r.status,
    categoryId: r.categoryId,
    logoUrl: r.logoUrl,
    promptpayTarget: r.promptpayTarget,
    hasKioskPin: r.kioskPinHash != null,
    selfService: r.selfService,
    onlineOrderingEnabled: r.onlineOrderingEnabled,
    pickupEnabled: r.pickupEnabled,
    deliveryEnabled: r.deliveryEnabled,
    deliveryFeeSatang: r.deliveryFeeSatang,
    deliveryNotes: r.deliveryNotes,
    minOrderSatang: r.minOrderSatang,
    menuOptionsAllowedByAdmin: r.menuOptionsAllowedByAdmin,
    loyaltyAllowedByAdmin: r.loyaltyAllowedByAdmin,
    loyaltyEnabled: r.loyaltyEnabled,
    promotionsAllowedByAdmin: r.promotionsAllowedByAdmin,
    promotionsEnabled: r.promotionsEnabled,
    printAllowedByAdmin: r.printAllowedByAdmin,
    printEnabled: r.printEnabled,
    retailAllowedByAdmin: r.retailAllowedByAdmin,
    retailEnabled: r.retailEnabled,
    rentalAllowedByAdmin: r.rentalAllowedByAdmin,
    rentalEnabled: r.rentalEnabled,
    luckyDrawAllowedByAdmin: r.luckyDrawAllowedByAdmin,
    luckyDrawEnabled: r.luckyDrawEnabled,
    rentalBookingRequireApproval: r.rentalBookingRequireApproval,
    rentalBookingDepositSatang: r.rentalBookingDepositSatang,
    stampCardEnabled: r.stampCardEnabled,
    spendPointsEnabled: r.spendPointsEnabled,
    memberOtpEnabled: r.memberOtpEnabled,
    customerLinkMode: toCustomerLinkMode(r.customerLinkMode),
    memberSignupPaused: r.memberSignupPaused,
    memberPolicyOverrides: {
      newMemberOrderCapThb: r.memberOrderCapThb ?? null,
      newMemberMaxOpenOrders: r.memberMaxOpenOrders ?? null,
      signupsPerDevicePerDay: r.memberSignupsPerDay ?? null,
      maxPendingRequests: r.memberMaxPending ?? null,
      pendingExpiryHours: r.memberPendingExpiryHours ?? null,
      rejectCooldownDays: r.memberRejectCooldownDays ?? null,
    },
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export class DrizzleShopRepository implements IShopRepository {
  async create(input: CreateShopInput): Promise<Shop> {
    const [r] = await db
      .insert(schema.shops)
      .values({
        name: input.name,
        slug: input.slug,
        categoryId: input.categoryId ?? null,
        logoUrl: input.logoUrl ?? null,
        promptpayTarget: input.promptpayTarget ?? null,
      })
      .returning();
    return toShop(r);
  }

  async findById(id: string): Promise<Shop | null> {
    const r = await db.query.shops.findFirst({ where: eq(schema.shops.id, id) });
    return r ? toShop(r) : null;
  }

  async findBySlug(slug: string): Promise<Shop | null> {
    const r = await db.query.shops.findFirst({
      where: eq(schema.shops.slug, slug),
    });
    return r ? toShop(r) : null;
  }

  async list(): Promise<Shop[]> {
    const rows = await db.query.shops.findMany({
      orderBy: asc(schema.shops.createdAt),
    });
    return rows.map(toShop);
  }

  async updateSettings(
    id: string,
    input: UpdateShopSettingsInput,
  ): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.categoryId !== undefined
          ? { categoryId: input.categoryId }
          : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        ...(input.promptpayTarget !== undefined
          ? { promptpayTarget: input.promptpayTarget }
          : {}),
        ...(input.kioskPinHash !== undefined
          ? { kioskPinHash: input.kioskPinHash }
          : {}),
        ...(input.onlineOrderingEnabled !== undefined
          ? { onlineOrderingEnabled: input.onlineOrderingEnabled }
          : {}),
        ...(input.pickupEnabled !== undefined
          ? { pickupEnabled: input.pickupEnabled }
          : {}),
        ...(input.deliveryEnabled !== undefined
          ? { deliveryEnabled: input.deliveryEnabled }
          : {}),
        ...(input.deliveryFeeSatang !== undefined
          ? { deliveryFeeSatang: input.deliveryFeeSatang }
          : {}),
        ...(input.deliveryNotes !== undefined
          ? { deliveryNotes: input.deliveryNotes }
          : {}),
        ...(input.minOrderSatang !== undefined
          ? { minOrderSatang: input.minOrderSatang }
          : {}),
        ...(input.loyaltyEnabled !== undefined
          ? { loyaltyEnabled: input.loyaltyEnabled }
          : {}),
        ...(input.promotionsEnabled !== undefined
          ? { promotionsEnabled: input.promotionsEnabled }
          : {}),
        ...(input.printEnabled !== undefined
          ? { printEnabled: input.printEnabled }
          : {}),
        ...(input.retailEnabled !== undefined
          ? { retailEnabled: input.retailEnabled }
          : {}),
        ...(input.rentalEnabled !== undefined
          ? { rentalEnabled: input.rentalEnabled }
          : {}),
        ...(input.luckyDrawEnabled !== undefined
          ? { luckyDrawEnabled: input.luckyDrawEnabled }
          : {}),
        ...(input.rentalBookingRequireApproval !== undefined
          ? { rentalBookingRequireApproval: input.rentalBookingRequireApproval }
          : {}),
        ...(input.rentalBookingDepositSatang !== undefined
          ? { rentalBookingDepositSatang: input.rentalBookingDepositSatang }
          : {}),
        ...(input.stampCardEnabled !== undefined
          ? { stampCardEnabled: input.stampCardEnabled }
          : {}),
        ...(input.spendPointsEnabled !== undefined
          ? { spendPointsEnabled: input.spendPointsEnabled }
          : {}),
        ...(input.memberOtpEnabled !== undefined
          ? { memberOtpEnabled: input.memberOtpEnabled }
          : {}),
        ...(input.memberPolicy
          ? {
              memberOrderCapThb: input.memberPolicy.newMemberOrderCapThb,
              memberMaxOpenOrders: input.memberPolicy.newMemberMaxOpenOrders,
              memberSignupsPerDay: input.memberPolicy.signupsPerDevicePerDay,
              memberMaxPending: input.memberPolicy.maxPendingRequests,
              memberPendingExpiryHours: input.memberPolicy.pendingExpiryHours,
              memberRejectCooldownDays: input.memberPolicy.rejectCooldownDays,
            }
          : {}),
        ...(input.customerLinkMode !== undefined
          ? { customerLinkMode: input.customerLinkMode }
          : {}),
        ...(input.memberSignupPaused !== undefined
          ? { memberSignupPaused: input.memberSignupPaused }
          : {}),
      })
      .where(eq(schema.shops.id, id))
      .returning();
    return toShop(r);
  }

  async setStatus(id: string, status: ShopStatus): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ status })
      .where(eq(schema.shops.id, id))
      .returning();
    return toShop(r);
  }

  async setSelfService(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ selfService: on })
      .where(eq(schema.shops.id, id))
      .returning();
    return toShop(r);
  }

  async setMenuOptionsAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ menuOptionsAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบร้านค้า");
    return toShop(r);
  }

  async setLoyaltyAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ loyaltyAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    return toShop(r);
  }

  async setPromotionsAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ promotionsAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    return toShop(r);
  }

  async setPrintAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ printAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบร้านค้า");
    return toShop(r);
  }

  async setRetailAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ retailAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบร้านค้า");
    return toShop(r);
  }

  async setRentalAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ rentalAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบร้านค้า");
    return toShop(r);
  }

  async setLuckyDrawAllowedByAdmin(id: string, on: boolean): Promise<Shop> {
    const [r] = await db
      .update(schema.shops)
      .set({ luckyDrawAllowedByAdmin: on })
      .where(eq(schema.shops.id, id))
      .returning();
    if (!r) throw new Error("ไม่พบร้านค้า");
    return toShop(r);
  }

  async getKioskPinHash(id: string): Promise<string | null> {
    const r = await db.query.shops.findFirst({
      where: eq(schema.shops.id, id),
      columns: { kioskPinHash: true },
    });
    return r?.kioskPinHash ?? null;
  }

  async getStaticJoinToken(id: string): Promise<string | null> {
    const r = await db.query.shops.findFirst({
      where: eq(schema.shops.id, id),
      columns: { staticJoinToken: true },
    });
    if (!r) return null;
    if (r.staticJoinToken) return r.staticJoinToken;
    // Lazy backfill (shops created before migration 0015 without a token).
    const token = generateStaticJoinToken();
    await db
      .update(schema.shops)
      .set({ staticJoinToken: token })
      .where(and(eq(schema.shops.id, id), isNull(schema.shops.staticJoinToken)));
    const again = await db.query.shops.findFirst({
      where: eq(schema.shops.id, id),
      columns: { staticJoinToken: true },
    });
    return again?.staticJoinToken ?? token;
  }

  async rotateStaticJoinToken(
    id: string,
    newToken: string,
    nowIso: string,
  ): Promise<void> {
    await db
      .update(schema.shops)
      .set({ staticJoinToken: newToken, staticJoinTokenRotatedAt: nowIso })
      .where(eq(schema.shops.id, id));
  }
}
