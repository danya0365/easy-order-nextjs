import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { PrintJob } from "@/src/domain/entities";
import {
  calculatePrintPrice,
  PRINT_MAX_PAGES,
  type PrintQuoteBreakdown,
} from "@/src/domain/services/print-pricing";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import { PrintServiceError } from "./print-member";

export interface AdjustPrintPageCountInput {
  shopId: string;
  jobId: string;
  pageCount: number;
}

/**
 * Staff corrects the page count of an unpaid job before printing starts.
 * Recomputes and re-locks the price snapshot from the shop's current rates.
 */
export class AdjustPrintPageCountUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly pricing: IPrintPricingRepository,
  ) {}

  async execute(
    input: AdjustPrintPageCountInput,
  ): Promise<{ job: PrintJob; quote: PrintQuoteBreakdown }> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

    const job = await this.jobs.findById(input.jobId);
    if (!job) throw new PrintServiceError("not_found");
    if (job.shopId !== input.shopId) throw new PrintServiceError("forbidden");
    if (job.paymentStatus === "paid") {
      throw new PrintServiceError("already_paid");
    }
    if (job.status !== "received") {
      throw new PrintServiceError("invalid_transition");
    }
    if (
      !Number.isInteger(input.pageCount) ||
      input.pageCount < 1 ||
      input.pageCount > PRINT_MAX_PAGES
    ) {
      throw new PrintServiceError("invalid_input");
    }

    const rule = await resolvePrintPricingRule(this.pricing, shop.id);
    const quote = calculatePrintPrice(
      {
        pageCount: input.pageCount,
        copies: job.copies,
        colorMode: job.colorMode,
        paperSize: job.paperSize,
        sided: job.sided,
      },
      rule,
    );
    const updated = await this.jobs.updateQuote(job.id, {
      pageCount: quote.pageCount,
      priceSatang: quote.totalSatang,
      quoteLockedAt: new Date().toISOString(),
    });
    return { job: updated, quote };
  }
}
