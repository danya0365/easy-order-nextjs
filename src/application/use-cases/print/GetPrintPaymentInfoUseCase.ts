import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { PrintJob, Shop } from "@/src/domain/entities";
import { PrintServiceError, resolvePrintMember } from "./print-member";

/**
 * Validate that a bound member owns an unpaid PromptPay print job and return
 * the shop + job so the presentation layer can render its QR.
 */
export class GetPrintPaymentInfoUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
  ) {}

  async execute(input: {
    slug: string;
    memberToken: string | null;
    jobId: string;
  }): Promise<{ shop: Shop; job: PrintJob }> {
    const { shop, customer } = await resolvePrintMember(
      this.shops,
      this.devices,
      input.slug,
      input.memberToken,
    );
    const job = await this.jobs.findById(input.jobId);
    if (!job) throw new PrintServiceError("not_found");
    if (job.shopId !== shop.id || job.customerId !== customer.id) {
      throw new PrintServiceError("forbidden");
    }
    if (job.paymentStatus === "paid") {
      throw new PrintServiceError("already_paid");
    }
    if (job.status === "cancelled") {
      throw new PrintServiceError("invalid_transition");
    }
    if (job.paymentMethod !== "promptpay_qr") {
      throw new PrintServiceError("invalid_input");
    }
    if (job.priceSatang <= 0) {
      throw new PrintServiceError("page_count_required");
    }
    return { shop, job };
  }
}
