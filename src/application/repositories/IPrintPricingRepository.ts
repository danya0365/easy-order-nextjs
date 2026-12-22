import type { PrintPricingRule } from "@/src/domain/entities";
import type { PrintPricingRuleLike } from "@/src/domain/services/print-pricing";

export interface UpsertPrintPricingInput extends PrintPricingRuleLike {
  shopId: string;
}

export interface IPrintPricingRepository {
  findByShop(shopId: string): Promise<PrintPricingRule | null>;
  upsert(input: UpsertPrintPricingInput): Promise<PrintPricingRule>;
}
