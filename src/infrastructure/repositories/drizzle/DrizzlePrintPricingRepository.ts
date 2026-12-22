import "server-only";

import { eq } from "drizzle-orm";
import { db, schema } from "@/src/infrastructure/db/client";
import type { PrintPricingRule } from "@/src/domain/entities";
import type {
  IPrintPricingRepository,
  UpsertPrintPricingInput,
} from "@/src/application/repositories/IPrintPricingRepository";

type Row = typeof schema.printPricingRules.$inferSelect;

function toRule(r: Row): PrintPricingRule {
  return {
    shopId: r.shopId,
    bwPriceSatangPerPage: r.bwPriceSatangPerPage,
    colorPriceSatangPerPage: r.colorPriceSatangPerPage,
    a3SurchargeSatang: r.a3SurchargeSatang,
    a5SurchargeSatang: r.a5SurchargeSatang,
    letterSurchargeSatang: r.letterSurchargeSatang,
    doubleSidedDiscountPercent: r.doubleSidedDiscountPercent,
    minimumChargeSatang: r.minimumChargeSatang,
    updatedAt: r.updatedAt,
  };
}

export class DrizzlePrintPricingRepository implements IPrintPricingRepository {
  async findByShop(shopId: string): Promise<PrintPricingRule | null> {
    const r = await db.query.printPricingRules.findFirst({
      where: eq(schema.printPricingRules.shopId, shopId),
    });
    return r ? toRule(r) : null;
  }

  async upsert(input: UpsertPrintPricingInput): Promise<PrintPricingRule> {
    const now = new Date().toISOString();
    const values = {
      shopId: input.shopId,
      bwPriceSatangPerPage: input.bwPriceSatangPerPage,
      colorPriceSatangPerPage: input.colorPriceSatangPerPage,
      a3SurchargeSatang: input.a3SurchargeSatang,
      a5SurchargeSatang: input.a5SurchargeSatang,
      letterSurchargeSatang: input.letterSurchargeSatang,
      doubleSidedDiscountPercent: input.doubleSidedDiscountPercent,
      minimumChargeSatang: input.minimumChargeSatang,
      updatedAt: now,
    };
    const [r] = await db
      .insert(schema.printPricingRules)
      .values(values)
      .onConflictDoUpdate({
        target: schema.printPricingRules.shopId,
        set: {
          bwPriceSatangPerPage: values.bwPriceSatangPerPage,
          colorPriceSatangPerPage: values.colorPriceSatangPerPage,
          a3SurchargeSatang: values.a3SurchargeSatang,
          a5SurchargeSatang: values.a5SurchargeSatang,
          letterSurchargeSatang: values.letterSurchargeSatang,
          doubleSidedDiscountPercent: values.doubleSidedDiscountPercent,
          minimumChargeSatang: values.minimumChargeSatang,
          updatedAt: now,
        },
      })
      .returning();
    return toRule(r);
  }
}
