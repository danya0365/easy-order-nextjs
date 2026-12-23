import type { Shop } from "../entities";

/** Lucky Draw rewards module is live only when admin allowed AND shop enabled. */
export function isLuckyDrawEffective(shop: Shop): boolean {
  return shop.luckyDrawAllowedByAdmin && shop.luckyDrawEnabled;
}
