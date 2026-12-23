"use server";

import { revalidatePath } from "next/cache";

import { container } from "@/src/infrastructure/di/container";
import { requireRole } from "@/src/infrastructure/auth/session";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { DemoDataUseCase } from "@/src/application/use-cases/admin/DemoDataUseCase";
import { AdminUpdateShopContactUseCase } from "@/src/application/use-cases/shop/AdminUpdateShopContactUseCase";
import { getClientIp } from "@/src/presentation/lib/request-ip";

export interface AdminConfigState {
  error?: string;
  success?: string;
}

/** Platform admin: set a shop's public phone / PromptPay / LINE / Facebook. */
export async function adminUpdateShopContactAction(
  _prev: AdminConfigState,
  formData: FormData,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    const shopId = String(formData.get("shopId") ?? "");
    const saved = await new AdminUpdateShopContactUseCase(
      container.shopRepository,
      container.shopProfileRepository,
    ).execute(shopId, {
      phone: String(formData.get("phone") ?? ""),
      promptpayTarget: String(formData.get("promptpayTarget") ?? ""),
      line: String(formData.get("line") ?? ""),
      facebookUrl: String(formData.get("facebookUrl") ?? ""),
    });
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopContactUpdatedByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      // Which fields are set (not the values — PromptPay ids are personal data).
      metadata: {
        phone: !!saved.phone,
        promptpay: !!saved.promptpayTarget,
        line: !!saved.lineUrl,
        facebook: !!saved.facebookUrl,
      },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    const shop = await container.shopRepository.findById(shopId);
    if (shop) {
      revalidatePath(`/s/${shop.slug}`);
      revalidatePath(`/s/${shop.slug}/order`);
    }
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Platform feature switches (menu options, item detail). Platform admin only. */
export async function updatePlatformFeatureSwitchesAction(
  _prev: AdminConfigState,
  formData: FormData,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    const menuOptionsEnabled = formData.get("menuOptionsEnabled") === "on";
    const itemDetailEnabled = formData.get("itemDetailEnabled") === "on";
    const riderAvailabilityMode =
      formData.get("riderAvailabilityMode") === "per_shop" ? "per_shop" : "global";
    await container.platformSettingsRepository.update({
      menuOptionsEnabled,
      itemDetailEnabled,
      riderAvailabilityMode,
    });
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.platformSettingsUpdated,
      targetType: "platform_settings",
      targetId: "default",
      ip: await getClientIp(),
      metadata: { settings: "features", menuOptionsEnabled, itemDetailEnabled, riderAvailabilityMode },
    });
    revalidatePath("/admin/settings");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Admin per-shop switch: allow menu options/add-ons for this shop. */
export async function setShopMenuOptionsAllowedAction(
  shopId: string,
  allowed: boolean,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    await container.shopRepository.setMenuOptionsAllowedByAdmin(shopId, allowed);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopFeatureToggledByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { feature: "menu_options", allowed },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    revalidatePath("/shop/menu");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Admin per-shop switch: allow the retail (drinks/snacks) module for this shop. */
export async function setShopRetailAllowedAction(
  shopId: string,
  allowed: boolean,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    await container.shopRepository.setRetailAllowedByAdmin(shopId, allowed);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopFeatureToggledByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { feature: "retail", allowed },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    revalidatePath("/shop/settings");
    revalidatePath("/shop/products");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Admin per-shop switch: allow the rental (PS5 / hourly equipment) module for this shop. */
export async function setShopRentalAllowedAction(
  shopId: string,
  allowed: boolean,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    await container.shopRepository.setRentalAllowedByAdmin(shopId, allowed);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopFeatureToggledByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { feature: "rental", allowed },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    revalidatePath("/shop/settings");
    revalidatePath("/shop/rental");
    revalidatePath("/shop/rental/resources");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Admin per-shop switch: allow the document printing service for this shop. */
export async function setShopPrintAllowedAction(
  shopId: string,
  allowed: boolean,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    await container.shopRepository.setPrintAllowedByAdmin(shopId, allowed);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopFeatureToggledByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { feature: "print", allowed },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    revalidatePath("/shop/settings");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Admin per-shop switch: allow the lucky draw rewards module for this shop. */
export async function setShopLuckyDrawAllowedAction(
  shopId: string,
  allowed: boolean,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    await container.shopRepository.setLuckyDrawAllowedByAdmin(shopId, allowed);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.shopFeatureToggledByAdmin,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { feature: "lucky_draw", allowed },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    revalidatePath("/shop/settings");
    revalidatePath("/shop/lucky-draw");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

function demoUseCase() {
  return new DemoDataUseCase(
    container.demoDataRepository,
    container.menuItemRepository,
    container.shopRepository,
  );
}

/** Platform admin: seed labelled demo orders / members / rider history for a shop. */
export async function seedDemoDataAction(
  _prev: AdminConfigState,
  formData: FormData,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    const shopId = String(formData.get("shopId") ?? "");
    const num = (k: string) => Number(formData.get(k) ?? 0) || 0;
    const res = await demoUseCase().seed(shopId, {
      orders: num("orders"),
      customers: num("customers"),
      riders: num("riders"),
    });
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.demoDataSeeded,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { batchId: res.batchId, orders: res.orders, customers: res.customers, riders: res.riders },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    return { success: "seeded" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Platform admin: remove ONLY rows created by the demo tool for a shop. */
export async function clearDemoDataAction(
  _prev: AdminConfigState,
  formData: FormData,
): Promise<AdminConfigState> {
  try {
    const admin = await requireRole("platform_admin");
    const shopId = String(formData.get("shopId") ?? "");
    const res = await demoUseCase().clear(shopId);
    await container.auditLogger.record({
      actorUserId: admin.id,
      actorRole: admin.role,
      action: AUDIT_ACTIONS.demoDataCleared,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { orders: res.orders, customers: res.customers, riders: res.riders },
    });
    revalidatePath(`/admin/shops/${shopId}`);
    return { success: "cleared" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
