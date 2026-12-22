import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintFileRepository } from "@/src/application/repositories/IPrintFileRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type {
  PrintColorMode,
  PrintJobWithFiles,
  PrintPaperSize,
  PrintPaymentMethod,
  PrintSided,
} from "@/src/domain/entities";
import { clampCopies } from "@/src/domain/services/print-job";
import {
  calculatePrintPrice,
  DEFAULT_PRINT_PRICING,
  PRINT_MAX_PAGES,
} from "@/src/domain/services/print-pricing";
import { tabDecision } from "@/src/domain/services/credit-tab";
import {
  PRINT_MAX_FILES,
  PRINT_MAX_FILE_BYTES,
  belongsToPrintOwner,
  isAllowedPrintContentType,
} from "@/src/application/services/print-media";
import { EstimatePrintPagesUseCase } from "./EstimatePrintPagesUseCase";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import {
  generateUniquePrintCode,
  PrintServiceError,
  resolvePrintMember,
} from "./print-member";

export interface CreatePrintJobFileInput {
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
}

export interface CreatePrintJobUseCaseInput {
  slug: string;
  memberToken: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  note?: string | null;
  /** Customer-confirmed page count (omitted = estimate from files). */
  pageCount?: number | null;
  /** How the customer will pay (default cash at counter). */
  paymentMethod?: PrintPaymentMethod;
  files: CreatePrintJobFileInput[];
}

const COLOR_MODES = ["color", "bw"] as const;
const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
const SIDED_OPTIONS = ["single", "double"] as const;
const PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

/** Create a print job for a bound member and attach its verified upload keys. */
export class CreatePrintJobUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly files: IPrintFileRepository,
    /** Optional: per-shop pricing rules (omitted = built-in defaults). */
    private readonly pricing?: IPrintPricingRepository,
    /** Optional: storage for PDF page estimation. */
    private readonly storage?: ISlipStorage,
    /** Optional: customer credit ("tab") pre-check. */
    private readonly credit?: ICustomerCreditRepository,
  ) {}

  async execute(input: CreatePrintJobUseCaseInput): Promise<PrintJobWithFiles> {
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
    const paymentMethod: PrintPaymentMethod = input.paymentMethod ?? "cash";
    if (!(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      throw new PrintServiceError("invalid_input");
    }
    if (paymentMethod === "promptpay_qr" && !shop.promptpayTarget) {
      throw new PrintServiceError("promptpay_unavailable");
    }
    const note = input.note?.trim() || null;
    if (note && note.length > 300) {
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
        !Number.isFinite(f.sizeBytes) ||
        f.sizeBytes <= 0 ||
        f.sizeBytes > PRINT_MAX_FILE_BYTES
      ) {
        throw new PrintServiceError("file_size");
      }
      if (!f.fileName.trim() || f.fileName.length > 200) {
        throw new PrintServiceError("invalid_input");
      }
    }

    const customerName =
      (input.customerName ?? "").trim() ||
      customer.displayName?.trim() ||
      customer.phone;
    if (customerName.length < 1 || customerName.length > 80) {
      throw new PrintServiceError("invalid_input");
    }
    const customerPhone =
      (input.customerPhone ?? "").trim() || customer.phone || null;
    if (customerPhone && customerPhone.length > 30) {
      throw new PrintServiceError("invalid_input");
    }

    let pageCount = 0;
    if (input.pageCount !== undefined && input.pageCount !== null) {
      if (
        !Number.isInteger(input.pageCount) ||
        input.pageCount < 1 ||
        input.pageCount > PRINT_MAX_PAGES
      ) {
        throw new PrintServiceError("invalid_input");
      }
      pageCount = input.pageCount;
    } else if (this.storage) {
      const estimate = await new EstimatePrintPagesUseCase(
        this.storage,
      ).execute(input.files);
      pageCount = estimate.pageCount;
    }

    const copies = clampCopies(input.copies);
    const rule = this.pricing
      ? await resolvePrintPricingRule(this.pricing, shop.id)
      : DEFAULT_PRINT_PRICING;
    const quote = calculatePrintPrice(
      {
        pageCount,
        copies,
        colorMode: input.colorMode,
        paperSize: input.paperSize,
        sided: input.sided,
      },
      rule,
    );

    // "ลงบัญชี" requires an eligible credit account — reject before creating.
    if (paymentMethod === "tab") {
      if (!this.credit) throw new PrintServiceError("tab_denied");
      const decisionNow = new Date();
      const account = await this.credit.findAccount(shop.id, customer.id);
      const bills = account
        ? await this.credit.listOpenBills(shop.id, customer.id, decisionNow)
        : [];
      const decision = tabDecision({
        account,
        orderTotalSatang: quote.totalSatang,
        hasOverdueBill: bills.some((b) => b.overdue),
      });
      if (!decision.allowed || !account) {
        throw new PrintServiceError("tab_denied");
      }
    }

    const now = new Date().toISOString();
    const code = await generateUniquePrintCode(this.jobs);
    const job = await this.jobs.create({
      shopId: shop.id,
      customerId: customer.id,
      code,
      customerName,
      customerPhone,
      copies,
      colorMode: input.colorMode,
      paperSize: input.paperSize,
      sided: input.sided,
      note,
      pageCount: quote.pageCount,
      priceSatang: quote.totalSatang,
      paymentMethod,
      quoteLockedAt: now,
    });

    const attached = await this.files.createMany(
      input.files.map((f) => ({
        jobId: job.id,
        shopId: shop.id,
        storageKey: f.storageKey,
        fileName: f.fileName.trim(),
        sizeBytes: Math.floor(f.sizeBytes),
        contentType: f.contentType.trim().toLowerCase(),
      })),
    );

    return { ...job, files: attached };
  }
}
