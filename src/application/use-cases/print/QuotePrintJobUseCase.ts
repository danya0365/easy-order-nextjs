import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { PrintJob } from "@/src/domain/entities";
import {
  calculatePrintPrice,
  type PrintPricingRuleLike,
  type PrintQuoteBreakdown,
} from "@/src/domain/services/print-pricing";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import { PrintServiceError } from "./print-member";

export interface QuotePrintJobResult {
  job: PrintJob;
  rule: PrintPricingRuleLike;
  quote: PrintQuoteBreakdown;
}

/** Authoritative quote for an existing job (reads its page count + shop rates). */
export class QuotePrintJobUseCase {
  constructor(
    private readonly jobs: IPrintJobRepository,
    private readonly pricing: IPrintPricingRepository,
  ) {}

  async execute(shopId: string, jobId: string): Promise<QuotePrintJobResult> {
    const job = await this.jobs.findById(jobId);
    if (!job) throw new PrintServiceError("not_found");
    if (job.shopId !== shopId) throw new PrintServiceError("forbidden");
    const rule = await resolvePrintPricingRule(this.pricing, shopId);
    const quote = calculatePrintPrice(job, rule);
    return { job, rule, quote };
  }
}
