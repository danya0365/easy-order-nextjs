import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { PrintJobWithFiles } from "@/src/domain/entities";
import { PrintServiceError, resolvePrintMember } from "./print-member";

/** Look up a job by tracking code — only the member who owns it (same shop). */
export class GetPrintJobByCodeUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
  ) {}

  async execute(input: {
    slug: string;
    memberToken: string | null;
    code: string;
  }): Promise<PrintJobWithFiles> {
    const { shop, customer } = await resolvePrintMember(
      this.shops,
      this.devices,
      input.slug,
      input.memberToken,
    );
    const normalized = input.code.trim().toUpperCase();
    if (!normalized) throw new PrintServiceError("invalid_input");
    const job = await this.jobs.findByCodeWithFiles(normalized, shop.id);
    if (!job || job.customerId !== customer.id) {
      throw new PrintServiceError("not_found");
    }
    return job;
  }
}
