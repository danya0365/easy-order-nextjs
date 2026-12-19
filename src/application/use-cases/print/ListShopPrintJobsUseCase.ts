import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { PrintJobWithFiles } from "@/src/domain/entities";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { PrintServiceError } from "./print-member";

/** Shop print queue — scoped by shopId, newest first. */
export class ListShopPrintJobsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly jobs: IPrintJobRepository,
  ) {}

  async execute(shopId: string): Promise<PrintJobWithFiles[]> {
    const shop = await this.shops.findById(shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");
    return this.jobs.listByShopWithFiles(shop.id);
  }
}
