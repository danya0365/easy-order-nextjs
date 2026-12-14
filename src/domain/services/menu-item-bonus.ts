/**
 * Per-item loyalty bonus ("แต้มพิเศษ"): an optional extra number of points a
 * menu item earns per unit when purchased — on top of the shop's spend-based
 * points. Shops use it to clear near-expiry stock.
 *
 * The active value is resolved when an order is placed and snapshotted onto the
 * order line, so editing the promo later never rewrites historical orders.
 */

export const MAX_BONUS_POINTS_PER_ITEM = 1000;

export interface MenuItemBonusFields {
  bonusPointsEnabled: boolean;
  bonusPoints: number;
  bonusStartsAt: string | null;
  bonusEndsAt: string | null;
}

/** Parse an ISO instant; returns null for empty/invalid input. */
function parseInstant(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Bonus points per unit that should be awarded for a purchase right now.
 * Returns 0 when the toggle is off, the value is not positive, or `now` is
 * outside the promo window (null bounds are open-ended). Invalid date strings
 * are treated as unbounded so a typo never silently disables a live promo.
 */
export function activeBonusPoints(
  item: MenuItemBonusFields,
  now: Date = new Date(),
): number {
  if (!item.bonusPointsEnabled) return 0;
  const points = Math.floor(item.bonusPoints);
  if (!Number.isFinite(points) || points <= 0) return 0;

  const at = now.getTime();
  const starts = parseInstant(item.bonusStartsAt);
  if (starts !== null && at < starts) return 0;
  const ends = parseInstant(item.bonusEndsAt);
  if (ends !== null && at > ends) return 0;

  return points;
}
