"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireShopWrite } from "@/src/infrastructure/auth/session";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bahtToSatang } from "@/src/presentation/lib/money";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { UpdateRetailModuleSettingsUseCase } from "@/src/application/use-cases/retail/UpdateRetailModuleSettingsUseCase";
import { CreateProductUseCase } from "@/src/application/use-cases/retail/CreateProductUseCase";
import { UpdateProductUseCase } from "@/src/application/use-cases/retail/UpdateProductUseCase";
import { AdjustStockUseCase } from "@/src/application/use-cases/retail/AdjustStockUseCase";
import { CheckLowStockNotificationsUseCase } from "@/src/application/use-cases/retail/CheckLowStockNotificationsUseCase";

export interface RetailActionState {
  error?: string;
  success?: string;
}

async function guardWriteRate(shopId: string, actorId: string): Promise<boolean> {
  const rl = await container.rateLimitRepository.hit(
    `retail_write:${shopId}:${actorId}`,
    120,
    60 * 60 * 1000,
  );
  return rl.allowed;
}

async function notifyLowStock(shopId: string): Promise<void> {
  await new CheckLowStockNotificationsUseCase({
    products: container.productRepository,
    rateLimit: container.rateLimitRepository,
    notificationService: container.notificationService,
  }).execute(shopId);
}

/** Shop: toggle the retail (drinks/snacks) module in settings. */
export async function updateRetailModuleAction(
  _prev: RetailActionState,
  formData: FormData,
): Promise<RetailActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardWriteRate(shopId, actor.id))) {
      return { error: "ทำรายการบ่อยเกินไป กรุณารอสักครู่" };
    }
    const shop = await new UpdateRetailModuleSettingsUseCase(
      container.shopRepository,
    ).execute(shopId, {
      retailEnabled: formData.get("retailEnabled") === "on",
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.retailModuleUpdated,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { retailEnabled: shop.retailEnabled },
    });
    revalidatePath("/shop/settings");
    revalidatePath("/shop/products");
    revalidatePath("/shop/new-order");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const optionalText = z.string().trim().max(80).optional().nullable();
const productInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: optionalText,
  sku: optionalText,
  barcode: optionalText,
  priceBaht: z.number().finite().min(0).max(1_000_000),
  costBaht: z.number().finite().min(0).max(1_000_000).optional().nullable(),
  unit: optionalText,
  trackStock: z.boolean().optional(),
  stockQty: z.number().int().min(0).max(1_000_000).optional(),
  lowStockThreshold: z.number().int().min(0).max(1_000_000).optional(),
  sortOrder: z.number().int().min(-100000).max(100000).optional(),
});

export type ProductFormInput = z.infer<typeof productInputSchema>;

/** Shop: create a retail product. */
export async function createProductAction(
  input: ProductFormInput,
): Promise<RetailActionState & { productId?: string }> {
  const t = await getTranslations("retail");
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardWriteRate(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const product = await new CreateProductUseCase(
      container.productRepository,
      container.shopRepository,
    ).execute({
      shopId,
      name: p.name,
      category: p.category ?? null,
      sku: p.sku ?? null,
      barcode: p.barcode ?? null,
      priceSatang: bahtToSatang(p.priceBaht),
      costSatang:
        p.costBaht === undefined || p.costBaht === null
          ? null
          : bahtToSatang(p.costBaht),
      unit: p.unit ?? null,
      trackStock: p.trackStock ?? true,
      stockQty: p.stockQty ?? 0,
      lowStockThreshold: p.lowStockThreshold ?? 0,
      sortOrder: p.sortOrder ?? 0,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.productCreated,
      targetType: "product",
      targetId: product.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        name: product.name,
        priceSatang: product.priceSatang,
        trackStock: product.trackStock,
        stockQty: product.stockQty,
      },
    });
    await notifyLowStock(shopId);
    revalidatePath("/shop/products");
    revalidatePath("/shop/products/movements");
    revalidatePath("/shop/new-order");
    return { success: "saved", productId: product.id };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

const updateProductSchema = productInputSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export type ProductUpdateInput = z.infer<typeof updateProductSchema>;

/** Shop: edit a retail product. */
export async function updateProductAction(
  productId: string,
  input: ProductUpdateInput,
): Promise<RetailActionState> {
  const t = await getTranslations("retail");
  const parsed = updateProductSchema.safeParse(input);
  if (!parsed.success || !productId) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardWriteRate(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const product = await new UpdateProductUseCase(
      container.productRepository,
    ).execute(shopId, productId, {
      ...(p.name !== undefined ? { name: p.name } : {}),
      ...(p.category !== undefined ? { category: p.category } : {}),
      ...(p.sku !== undefined ? { sku: p.sku } : {}),
      ...(p.barcode !== undefined ? { barcode: p.barcode } : {}),
      ...(p.priceBaht !== undefined
        ? { priceSatang: bahtToSatang(p.priceBaht) }
        : {}),
      ...(p.costBaht !== undefined
        ? {
            costSatang:
              p.costBaht === null ? null : bahtToSatang(p.costBaht),
          }
        : {}),
      ...(p.unit !== undefined ? { unit: p.unit } : {}),
      ...(p.trackStock !== undefined ? { trackStock: p.trackStock } : {}),
      ...(p.lowStockThreshold !== undefined
        ? { lowStockThreshold: p.lowStockThreshold }
        : {}),
      ...(p.sortOrder !== undefined ? { sortOrder: p.sortOrder } : {}),
      ...(p.isActive !== undefined ? { isActive: p.isActive } : {}),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.productUpdated,
      targetType: "product",
      targetId: product.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        name: product.name,
        priceSatang: product.priceSatang,
        isActive: product.isActive,
        trackStock: product.trackStock,
      },
    });
    await notifyLowStock(shopId);
    revalidatePath("/shop/products");
    revalidatePath("/shop/new-order");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Shop: quick active/inactive toggle for a product. */
export async function setProductActiveAction(
  productId: string,
  active: boolean,
): Promise<RetailActionState> {
  return updateProductAction(productId, { isActive: active });
}

const adjustStockSchema = z.object({
  productId: z.string().min(1),
  type: z.enum(["purchase", "adjust", "waste", "return"]),
  qty: z.number().int().min(-1_000_000).max(1_000_000),
  unitCostBaht: z.number().finite().min(0).max(1_000_000).optional().nullable(),
  note: z.string().trim().max(200).optional().nullable(),
});

export type AdjustStockActionInput = z.infer<typeof adjustStockSchema>;

/** Shop: restock / waste / adjust stock (append-only ledger). */
export async function adjustStockAction(
  input: AdjustStockActionInput,
): Promise<RetailActionState> {
  const t = await getTranslations("retail");
  const parsed = adjustStockSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardWriteRate(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const res = await new AdjustStockUseCase(
      container.productRepository,
    ).execute({
      shopId,
      productId: p.productId,
      type: p.type,
      qtyDelta: p.qty,
      unitCostSatang:
        p.unitCostBaht === undefined || p.unitCostBaht === null
          ? null
          : bahtToSatang(p.unitCostBaht),
      note: p.note ?? null,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.productStockAdjusted,
      targetType: "product",
      targetId: res.product.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        type: res.movement.type,
        qtyDelta: res.movement.qtyDelta,
        balanceAfter: res.movement.balanceAfter,
      },
    });
    await notifyLowStock(shopId);
    revalidatePath("/shop/products");
    revalidatePath("/shop/products/movements");
    revalidatePath("/shop/new-order");
    return { success: "saved" };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
