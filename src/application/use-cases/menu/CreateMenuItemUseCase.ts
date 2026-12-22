import type { MenuItem } from "@/src/domain/entities";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import type { IMenuCategoryRepository } from "@/src/application/repositories/IMenuCategoryRepository";
import { assertHalalMenuContent } from "@/src/domain/services/halal-menu";
import { normalizeMenuBonusInput } from "./menu-bonus-input";

export interface CreateMenuItemUseCaseInput {
  shopId: string;
  categoryId: string;
  name: string;
  description?: string | null;
  priceSatang: number;
  costSatang?: number | null;
  imageUrl?: string | null;
  bonusPointsEnabled?: boolean;
  bonusPoints?: number;
  bonusStartsAt?: string | null;
  bonusEndsAt?: string | null;
}

/** Add an item to a shop's menu, validating it and its parent category. */
export class CreateMenuItemUseCase {
  constructor(
    private readonly items: IMenuItemRepository,
    private readonly categories: IMenuCategoryRepository,
  ) {}

  async execute(input: CreateMenuItemUseCaseInput): Promise<MenuItem> {
    const name = input.name.trim();
    if (name.length < 1 || name.length > 80) {
      throw new Error("ชื่อเมนูต้องยาว 1–80 ตัวอักษร");
    }
    assertHalalMenuContent(name, input.description);
    if (!Number.isInteger(input.priceSatang) || input.priceSatang < 0) {
      throw new Error("ราคาไม่ถูกต้อง");
    }
    const costSatang = input.costSatang ?? null;
    if (
      costSatang !== null &&
      (!Number.isInteger(costSatang) || costSatang < 0)
    ) {
      throw new Error("ต้นทุนไม่ถูกต้อง");
    }
    const cat = await this.categories.findById(input.categoryId);
    if (!cat || cat.shopId !== input.shopId) {
      throw new Error("ไม่พบหมวดหมู่ในร้านนี้");
    }
    const existing = await this.items.listByShop(input.shopId);
    const bonus = normalizeMenuBonusInput({
      bonusPointsEnabled: input.bonusPointsEnabled,
      bonusPoints: input.bonusPoints,
      bonusStartsAt: input.bonusStartsAt,
      bonusEndsAt: input.bonusEndsAt,
    });
    return this.items.create({
      shopId: input.shopId,
      categoryId: input.categoryId,
      name,
      description: input.description?.trim() || null,
      priceSatang: input.priceSatang,
      costSatang,
      imageUrl: input.imageUrl ?? null,
      ...bonus,
      sortOrder: existing.length,
    });
  }
}
