import type { Shop } from "../entities";

/** Rental module is live only when admin allowed AND shop enabled. */
export function isRentalEffective(shop: Shop): boolean {
  return shop.rentalAllowedByAdmin && shop.rentalEnabled;
}
