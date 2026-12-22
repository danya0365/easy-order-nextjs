import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type {
  PrintColorMode,
  PrintJob,
  PrintPaperSize,
  PrintPaymentMethod,
  PrintSided,
} from "@/src/domain/entities";
import { clampCopies } from "@/src/domain/services/print-job";
import {
  calculatePrintPrice,
  PRINT_MAX_PAGES,
} from "@/src/domain/services/print-pricing";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import { generateUniquePrintCode, PrintServiceError } from "./print-member";

const COLOR_MODES = ["color", "bw"] as const;
const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
const SIDED_OPTIONS = ["single", "double"] as const;
const PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

export interface CreateWalkInPrintJobInput {
  shopId: string;
  customerName: string;
  customerPhone?: string | null;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  pageCount: number;
  note?: string | null;
  paymentMethod?: PrintPaymentMethod;
}

/** Staff creates a print job for a walk-in customer at the counter. */
export class CreateWalkInPrintJobUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly pricing: IPrintPricingRepository,
  ) {}

  async execute(input: CreateWalkInPrintJobInput): Promise<PrintJob> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

    const customerName = input.customerName.trim();
    if (customerName.length < 1 || customerName.length > 80) {
      throw new PrintServiceError("invalid_input");
    }
    const customerPhone = input.customerPhone?.trim() || null;
    if (customerPhone && customerPhone.length > 30) {
      throw new PrintServiceError("invalid_input");
    }
    if (!(COLOR_MODES as readonly string[]).includes(input.colorMode)) {
      throw new PrintServiceError("invalid_input");
    }
    if (!(PAPER_SIZES as readonly string[]).includes(input.paperSize)) {
      throw new PrintServiceError("invalid_input");
    }
    if (!(SIDED_OPTIONS as readonly string[]).includes(input.sided)) {
      throw new PrintServiceError("invalid_input");
    }
    if (
      !Number.isInteger(input.pageCount) ||
      input.pageCount < 1 ||
      input.pageCount > PRINT_MAX_PAGES
    ) {
      throw new PrintServiceError("invalid_input");
    }
    const paymentMethod: PrintPaymentMethod = input.paymentMethod ?? "cash";
    if (!(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      throw new PrintServiceError("invalid_input");
    }
    if (paymentMethod === "tab") {
      // Walk-in jobs have no member/customer account → cannot use a tab.
      throw new PrintServiceError("tab_denied");
    }
    if (paymentMethod === "promptpay_qr" && !shop.promptpayTarget) {
      throw new PrintServiceError("promptpay_unavailable");
    }
    const note = input.note?.trim() || null;
    if (note && note.length > 300) {
      throw new PrintServiceError("invalid_input");
    }

    const rule = await resolvePrintPricingRule(this.pricing, shop.id);
    const quote = calculatePrintPrice(
      {
        pageCount: input.pageCount,
        copies: clampCopies(input.copies),
        colorMode: input.colorMode,
        paperSize: input.paperSize,
        sided: input.sided,
      },
      rule,
    );
    const code = await generateUniquePrintCode(this.jobs);
    return this.jobs.create({
      shopId: shop.id,
      customerId: null,
      code,
      customerName,
      customerPhone,
      copies: quote.copies,
      colorMode: input.colorMode,
      paperSize: input.paperSize,
      sided: input.sided,
      note,
      pageCount: quote.pageCount,
      priceSatang: quote.totalSatang,
      paymentMethod,
      quoteLockedAt: new Date().toISOString(),
    });
  }
}
