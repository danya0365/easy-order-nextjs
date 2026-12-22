import type { MenuCategory, MenuItem } from "@/src/domain/entities";
import type { IMenuCategoryRepository } from "@/src/application/repositories/IMenuCategoryRepository";
import type { IMenuItemRepository } from "@/src/application/repositories/IMenuItemRepository";
import { activeBonusPoints } from "@/src/domain/services/menu-item-bonus";

/** Public-facing menu item shape — never includes internal fields like cost. */
export type PublicMenuItem = Omit<MenuItem, "costSatang">;

/** Menu item plus the bonus points that are live right now (0 = none). */
export type KioskMenuItem = PublicMenuItem & {
  bonusPointsActive: number;
};

export interface KioskMenuSection {
  category: MenuCategory;
  items: KioskMenuItem[];
}

/** Strip internal fields (cost) before a menu item leaves the server. */
export function toPublicMenuItem(item: MenuItem): PublicMenuItem {
  return {
    id: item.id,
    shopId: item.shopId,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    priceSatang: item.priceSatang,
    imageUrl: item.imageUrl,
    isAvailable: item.isAvailable,
    isRecommended: item.isRecommended,
    bonusPointsEnabled: item.bonusPointsEnabled,
    bonusPoints: item.bonusPoints,
    bonusStartsAt: item.bonusStartsAt,
    bonusEndsAt: item.bonusEndsAt,
    sortOrder: item.sortOrder,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/**
 * Read model for the kiosk: active categories, each with its available items.
 * Empty categories are dropped so customers never see an empty section.
 */
export class GetKioskMenuUseCase {
  constructor(
    private readonly categories: IMenuCategoryRepository,
    private readonly items: IMenuItemRepository,
  ) {}

  /**
   * `includeSoldOut` (customer-facing menus): also return unavailable items so
   * they can be shown as "sold out" (ordering is still rejected server-side).
   */
  async execute(
    shopId: string,
    opts: { includeSoldOut?: boolean; now?: Date } = {},
  ): Promise<KioskMenuSection[]> {
    const [categories, items] = await Promise.all([
      this.categories.listActiveByShop(shopId),
      opts.includeSoldOut
        ? this.items.listByShop(shopId)
        : this.items.listAvailableByShop(shopId),
    ]);
    const now = opts.now ?? new Date();
    const byCategory = new Map<string, KioskMenuItem[]>();
    for (const item of items) {
      const list = byCategory.get(item.categoryId) ?? [];
      list.push({
        ...toPublicMenuItem(item),
        bonusPointsActive: activeBonusPoints(item, now),
      });
      byCategory.set(item.categoryId, list);
    }
    return categories
      .map((category) => ({ category, items: byCategory.get(category.id) ?? [] }))
      .filter((section) => section.items.length > 0);
  }
}
