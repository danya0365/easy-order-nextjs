import type { Role } from "./roles";

/**
 * Per-staff POS permissions (branch_staff only; owner/admin always have all).
 * Stored as a JSON array on `users.permissions`. Staff start with `pos_sell`
 * (counter sales is their core job) and the owner grants refunds / shifts.
 */
export const STAFF_PERMISSIONS = [
  "pos_sell",
  "pos_refund",
  "pos_shift",
  "rental_manage",
  "credit_collect",
] as const;

export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

export const DEFAULT_STAFF_PERMISSIONS: readonly StaffPermission[] = ["pos_sell"];

export function isStaffPermission(value: unknown): value is StaffPermission {
  return (
    typeof value === "string" &&
    (STAFF_PERMISSIONS as readonly string[]).includes(value)
  );
}

/** Parse a stored JSON array (or an already-parsed array) into valid, unique permissions. */
export function normalizeStaffPermissions(input: unknown): StaffPermission[] {
  let raw: unknown = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: StaffPermission[] = [];
  for (const item of raw) {
    if (isStaffPermission(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

/** True when the user may perform `permission` (owner/admin implicitly allowed). */
export function hasStaffPermission(
  user: { role: Role; permissions?: readonly StaffPermission[] | null },
  permission: StaffPermission,
): boolean {
  if (user.role !== "branch_staff") return true;
  return (user.permissions ?? []).includes(permission);
}

export function hasAnyStaffPermission(
  user: { role: Role; permissions?: readonly StaffPermission[] | null },
): boolean {
  if (user.role !== "branch_staff") return true;
  return (user.permissions ?? []).length > 0;
}
