import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { Customer, PrintJobWithFiles, Shop } from "@/src/domain/entities";
import { resolvePrintMember } from "./print-member";

/** A customer's own print jobs for the shop (newest first). */
export class GetMyPrintJobsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
  ) {}

  async execute(input: {
    slug: string;
    memberToken: string | null;
  }): Promise<{
    shop: Shop;
    customer: Customer;
    jobs: PrintJobWithFiles[];
  }> {
    const { shop, customer } = await resolvePrintMember(
      this.shops,
      this.devices,
      input.slug,
      input.memberToken,
    );
    const jobs = await this.jobs.listByCustomerWithFiles(shop.id, customer.id);
    return { shop, customer, jobs };
  }
}
