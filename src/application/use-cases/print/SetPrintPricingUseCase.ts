import type { PrintPricingRule } from "@/src/domain/entities";
import type {
  IPrintPricingRepository,
  UpsertPrintPricingInput,
} from "@/src/application/repositories/IPrintPricingRepository";
import {
  assertValidPrintPricing,
  DEFAULT_PRINT_PRICING,
  type PrintPricingRuleLike,
} from "@/src/domain/services/print-pricing";

/** Load the shop's pricing rule, falling back to the built-in defaults. */
export async function resolvePrintPricingRule(
  repo: IPrintPricingRepository,
  shopId: string,
): Promise<PrintPricingRuleLike> {
  const saved = await repo.findByShop(shopId);
  if (!saved) return DEFAULT_PRINT_PRICING;
  return saved;
}

/** Read a shop's print pricing (saved row or defaults). */
export class GetPrintPricingUseCase {
  constructor(private readonly pricing: IPrintPricingRepository) {}

  async execute(shopId: string): Promise<{
    rule: PrintPricingRuleLike;
    isDefault: boolean;
  }> {
    const saved = await this.pricing.findByShop(shopId);
    return saved
      ? { rule: saved, isDefault: false }
      : { rule: DEFAULT_PRINT_PRICING, isDefault: true };
  }
}

/** Save a shop's document-printing rates (validated, integer satang). */
export class SetPrintPricingUseCase {
  constructor(private readonly pricing: IPrintPricingRepository) {}

  async execute(input: UpsertPrintPricingInput): Promise<PrintPricingRule> {
    assertValidPrintPricing(input);
    return this.pricing.upsert(input);
  }
}
