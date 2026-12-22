import type { User } from "@/src/domain/entities";
import type { IUserRepository } from "@/src/application/repositories/IUserRepository";
import {
  isStaffPermission,
  type StaffPermission,
} from "@/src/domain/types/permissions";

export interface UpdateStaffPermissionsInput {
  shopId: string;
  userId: string;
  permissions: string[];
}

/** Owner-only: replace a branch_staff account's POS permission set. */
export class UpdateStaffPermissionsUseCase {
  constructor(private readonly users: IUserRepository) {}

  async execute(input: UpdateStaffPermissionsInput): Promise<User> {
    const target = await this.users.findById(input.userId);
    if (
      !target ||
      target.shopId !== input.shopId ||
      target.role !== "branch_staff"
    ) {
      throw new Error("ไม่พบพนักงานในร้านนี้");
    }
    if (!Array.isArray(input.permissions)) {
      throw new Error("สิทธิ์การใช้งานไม่ถูกต้อง");
    }
    const invalid = input.permissions.some((p) => !isStaffPermission(p));
    if (invalid) throw new Error("สิทธิ์การใช้งานไม่ถูกต้อง");
    const unique = [...new Set(input.permissions)] as StaffPermission[];
    return this.users.setPermissions(target.id, unique);
  }
}
