import type { IPrintFileRepository } from "@/src/application/repositories/IPrintFileRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { PrintFile } from "@/src/domain/entities";
import type { Role } from "@/src/domain/types/roles";
import { PrintServiceError } from "./print-member";

export interface PrintFileAccessActor {
  user?: { role: Role; shopId: string | null } | null;
  memberTokens?: { token: string }[];
}

/** Authorize a print file download: admin, owning shop staff, or owning member. */
export class GetPrintFileUseCase {
  constructor(
    private readonly files: IPrintFileRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly devices: ICustomerDeviceRepository,
  ) {}

  async execute(
    fileId: string,
    actor: PrintFileAccessActor,
  ): Promise<PrintFile> {
    const file = await this.files.findById(fileId);
    if (!file) throw new PrintServiceError("not_found");

    let allowed = false;
    const user = actor.user;
    if (user) {
      if (user.role === "platform_admin") allowed = true;
      else if (
        (user.role === "shop_owner" || user.role === "branch_staff") &&
        user.shopId === file.shopId
      ) {
        allowed = true;
      }
    }
    if (!allowed) {
      const job = await this.jobs.findById(file.jobId);
      if (!job) throw new PrintServiceError("not_found");
      if (!job.customerId) throw new PrintServiceError("forbidden");
      for (const { token } of actor.memberTokens ?? []) {
        const device = await this.devices.findByToken(token);
        if (
          device &&
          device.customer.id === job.customerId &&
          device.customer.shopId === file.shopId
        ) {
          allowed = true;
          break;
        }
      }
    }
    if (!allowed) throw new PrintServiceError("forbidden");
    return file;
  }
}
