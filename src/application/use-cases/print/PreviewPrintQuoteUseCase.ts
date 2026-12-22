import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import type {
  PrintColorMode,
  PrintPaperSize,
  PrintSided,
} from "@/src/domain/entities";
import { clampCopies } from "@/src/domain/services/print-job";
import {
  calculatePrintPrice,
  PRINT_MAX_PAGES,
  type PrintPricingRuleLike,
  type PrintQuoteBreakdown,
} from "@/src/domain/services/print-pricing";
import {
  PRINT_MAX_FILES,
  PRINT_MAX_FILE_BYTES,
  belongsToPrintOwner,
  isAllowedPrintContentType,
} from "@/src/application/services/print-media";
import { EstimatePrintPagesUseCase } from "./EstimatePrintPagesUseCase";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import { PrintServiceError, resolvePrintMember } from "./print-member";

const COLOR_MODES = ["color", "bw"] as const;
const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
const SIDED_OPTIONS = ["single", "double"] as const;

export interface PreviewPrintQuoteFile {
  storageKey: string;
  contentType: string;
  fileName?: string;
  sizeBytes?: number;
}

export interface PreviewPrintQuoteInput {
  slug: string;
  memberToken: string | null;
  files: PreviewPrintQuoteFile[];
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  /** Customer-confirmed page count override (skips file estimation). */
  pageCount?: number | null;
}

export interface PreviewPrintQuoteResult {
  /** Page count used for the quote (estimated or override). */
  pageCount: number;
  /** Page count detected from files (before any override). */
  detectedPageCount: number;
  /** True when the customer must confirm/enter the page count. */
  manualRequired: boolean;
  quote: PrintQuoteBreakdown;
  rule: PrintPricingRuleLike;
}

/**
 * Customer-side quote preview before creating a job. Validates upload keys
 * belong to the member, estimates pages (PDF/image) or uses the customer's
 * explicit page count, then computes the price from the shop's DB rates.
 */
export class PreviewPrintQuoteUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly pricing: IPrintPricingRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(
    input: PreviewPrintQuoteInput,
  ): Promise<PreviewPrintQuoteResult> {
    const { shop, customer } = await resolvePrintMember(
      this.shops,
      this.devices,
      input.slug,
      input.memberToken,
    );

    if (!Array.isArray(input.files) || input.files.length === 0) {
      throw new PrintServiceError("invalid_files");
    }
    if (input.files.length > PRINT_MAX_FILES) {
      throw new PrintServiceError("too_many_files");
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
    if (!Number.isFinite(input.copies) || input.copies < 1) {
      throw new PrintServiceError("invalid_input");
    }

    const seen = new Set<string>();
    for (const f of input.files) {
      if (!belongsToPrintOwner(f.storageKey, shop.id, customer.id)) {
        throw new PrintServiceError("forbidden");
      }
      if (seen.has(f.storageKey)) throw new PrintServiceError("invalid_files");
      seen.add(f.storageKey);
      const contentType = f.contentType.trim().toLowerCase();
      if (!isAllowedPrintContentType(contentType)) {
        throw new PrintServiceError("file_type");
      }
      if (
        f.sizeBytes !== undefined &&
        (!Number.isFinite(f.sizeBytes) ||
          f.sizeBytes <= 0 ||
          f.sizeBytes > PRINT_MAX_FILE_BYTES)
      ) {
        throw new PrintServiceError("file_size");
      }
    }

    let overridePageCount: number | null = null;
    if (input.pageCount !== undefined && input.pageCount !== null) {
      if (
        !Number.isInteger(input.pageCount) ||
        input.pageCount < 1 ||
        input.pageCount > PRINT_MAX_PAGES
      ) {
        throw new PrintServiceError("invalid_input");
      }
      overridePageCount = input.pageCount;
    }

    let detectedPageCount = 0;
    let manualRequired = false;
    if (overridePageCount !== null) {
      detectedPageCount = overridePageCount;
    } else {
      const estimate = await new EstimatePrintPagesUseCase(
        this.storage,
      ).execute(
        input.files.map((f) => ({
          storageKey: f.storageKey,
          contentType: f.contentType.trim().toLowerCase(),
        })),
      );
      detectedPageCount = estimate.pageCount;
      manualRequired = estimate.manualRequired;
    }

    const pageCount = overridePageCount ?? detectedPageCount;
    const rule = await resolvePrintPricingRule(this.pricing, shop.id);
    const quote = calculatePrintPrice(
      {
        pageCount,
        copies: clampCopies(input.copies),
        colorMode: input.colorMode,
        paperSize: input.paperSize,
        sided: input.sided,
      },
      rule,
    );

    return {
      pageCount: quote.pageCount,
      detectedPageCount,
      manualRequired,
      quote,
      rule,
    };
  }
}
