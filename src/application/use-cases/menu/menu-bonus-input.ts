import { MAX_BONUS_POINTS_PER_ITEM } from "@/src/domain/services/menu-item-bonus";

export interface MenuBonusInput {
  bonusPointsEnabled?: boolean;
  bonusPoints?: number;
  bonusStartsAt?: string | null;
  bonusEndsAt?: string | null;
}

interface CurrentBonus {
  bonusPointsEnabled: boolean;
  bonusPoints: number;
  bonusStartsAt: string | null;
  bonusEndsAt: string | null;
}

function asInstant(v: string | null | undefined): number | null {
  if (!v) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Validate/normalise the per-item bonus fields for create/update. When editing,
 * pass the current item so a window can still be checked when only one bound
 * changes. Returns a patch holding only the fields that were provided.
 */
export function normalizeMenuBonusInput(
  input: MenuBonusInput,
  current?: CurrentBonus,
): MenuBonusInput {
  const patch: MenuBonusInput = {};

  if (input.bonusPoints !== undefined) {
    const points = Math.floor(input.bonusPoints);
    if (!Number.isFinite(points) || points < 0) {
      throw new Error("แต้มพิเศษต้องเป็นจำนวนเต็มไม่ติดลบ");
    }
    if (points > MAX_BONUS_POINTS_PER_ITEM) {
      throw new Error(`แต้มพิเศษต่อชิ้นต้องไม่เกิน ${MAX_BONUS_POINTS_PER_ITEM}`);
    }
    patch.bonusPoints = points;
  }
  if (input.bonusPointsEnabled !== undefined) {
    patch.bonusPointsEnabled = input.bonusPointsEnabled;
  }
  if (input.bonusStartsAt !== undefined) {
    patch.bonusStartsAt = input.bonusStartsAt;
  }
  if (input.bonusEndsAt !== undefined) {
    patch.bonusEndsAt = input.bonusEndsAt;
  }

  const nextEnabled =
    patch.bonusPointsEnabled ?? current?.bonusPointsEnabled ?? false;
  const nextPoints = patch.bonusPoints ?? current?.bonusPoints ?? 0;
  if (nextEnabled && nextPoints < 1) {
    throw new Error("เปิดแต้มพิเศษแล้วต้องระบุอย่างน้อย 1 แต้ม");
  }

  const starts =
    patch.bonusStartsAt !== undefined
      ? asInstant(patch.bonusStartsAt)
      : asInstant(current?.bonusStartsAt);
  const ends =
    patch.bonusEndsAt !== undefined
      ? asInstant(patch.bonusEndsAt)
      : asInstant(current?.bonusEndsAt);
  if (starts !== null && ends !== null && starts > ends) {
    throw new Error("วันเริ่มโปรต้องไม่หลังวันสิ้นสุด");
  }

  return patch;
}
