import type { Shop } from "../entities";

/** Document printing service is live only when admin allowed AND shop enabled. */
export function isPrintEffective(shop: Shop): boolean {
  return shop.printAllowedByAdmin && shop.printEnabled;
}
