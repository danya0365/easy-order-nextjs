import { nanoid } from "nanoid";

import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintFileRepository } from "@/src/application/repositories/IPrintFileRepository";
import type { IPrintPricingRepository } from "@/src/application/repositories/IPrintPricingRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import type {
  Customer,
  PrintColorMode,
  PrintJobWithFiles,
  PrintPaperSize,
  PrintPaymentMethod,
  PrintSided,
} from "@/src/domain/entities";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { clampCopies } from "@/src/domain/services/print-job";
import {
  calculatePrintPrice,
  PRINT_MAX_PAGES,
} from "@/src/domain/services/print-pricing";
import { tabDecision } from "@/src/domain/services/credit-tab";
import {
  PRINT_MAX_FILES,
  PRINT_MAX_FILE_BYTES,
  belongsToKioskPrintOwner,
  isAllowedPrintContentType,
  printKioskFileKey,
} from "@/src/application/services/print-media";
import { EstimatePrintPagesUseCase } from "./EstimatePrintPagesUseCase";
import { resolvePrintPricingRule } from "./SetPrintPricingUseCase";
import type { PrintUploadTarget } from "./RequestPrintUploadUrlsUseCase";
import type { PreviewPrintQuoteResult } from "./PreviewPrintQuoteUseCase";
import {
  generateUniquePrintCode,
  PrintServiceError,
} from "./print-member";

const COLOR_MODES = ["color", "bw"] as const;
const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
const SIDED_OPTIONS = ["single", "double"] as const;
const PAYMENT_METHODS = ["promptpay_qr", "cash", "tab"] as const;

export interface KioskPrintFileInput {
  storageKey: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
}

function validateKioskFile(f: KioskPrintFileInput, shopId: string, seen: Set<string>) {
  if (!belongsToKioskPrintOwner(f.storageKey, shopId)) {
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

/** Issue upload targets for the shop's kiosk device (no member binding needed). */
export class RequestKioskPrintUploadUrlsUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(input: {
    shopId: string;
    files: { fileName: string; contentType: string; sizeBytes: number }[];
  }): Promise<PrintUploadTarget[]> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

    if (!Array.isArray(input.files) || input.files.length === 0) {
      throw new PrintServiceError("invalid_files");
    }
    if (input.files.length > PRINT_MAX_FILES) {
      throw new PrintServiceError("too_many_files");
    }

    const batch = nanoid(12);
    return Promise.all(
      input.files.map(async (f, i) => {
        const fileName = f.fileName.trim();
        if (!fileName) throw new PrintServiceError("invalid_input");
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
        const storageKey = printKioskFileKey({
          shopId: shop.id,
          batch,
          index: i,
          fileName,
        });
        const presigned = this.storage.createUploadUrl
          ? await this.storage.createUploadUrl(storageKey, contentType)
          : null;
        const uploadUrl =
          presigned ??
          `/api/print-upload/${storageKey
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`;
        return {
          storageKey,
          uploadUrl,
          fileName,
          contentType,
          sizeBytes: f.sizeBytes,
        };
      }),
    );
  }
}

/** Preview the price of a kiosk upload against the shop's DB pricing rules. */
export class PreviewKioskPrintQuoteUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly pricing: IPrintPricingRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(input: {
    shopId: string;
    files: { storageKey: string; contentType: string; fileName?: string; sizeBytes?: number }[];
    copies: number;
    colorMode: PrintColorMode;
    paperSize: PrintPaperSize;
    sided: PrintSided;
    pageCount?: number | null;
  }): Promise<PreviewPrintQuoteResult> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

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
      if (!belongsToKioskPrintOwner(f.storageKey, shop.id)) {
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

export interface CreateKioskPrintJobInput {
  shopId: string;
  /** Optional member-device token (only used for the bound member / tab). */
  memberToken?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  copies: number;
  colorMode: PrintColorMode;
  paperSize: PrintPaperSize;
  sided: PrintSided;
  note?: string | null;
  pageCount?: number | null;
  paymentMethod?: PrintPaymentMethod;
  files: KioskPrintFileInput[];
}

/** Create a print job from the shop's kiosk device (walk-in or bound member). */
export class CreateKioskPrintJobUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly files: IPrintFileRepository,
    private readonly pricing: IPrintPricingRepository,
    private readonly storage: ISlipStorage,
    private readonly credit?: ICustomerCreditRepository,
  ) {}

  async execute(input: CreateKioskPrintJobInput): Promise<PrintJobWithFiles> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new PrintServiceError("not_found");
    if (!isPrintEffective(shop)) throw new PrintServiceError("print_disabled");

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
      validateKioskFile(f, shop.id, seen);
    }

    // Optional bound member (shop-scoped). A kiosk device is shared, so any
    // resolved member is still validated to belong to THIS shop.
    let member: Customer | null = null;
    if (input.memberToken) {
      const device = await this.devices.findByToken(input.memberToken);
      if (device && device.customer.shopId === shop.id && !device.customer.blockedAt) {
        member = device.customer;
      }
    }

    if (
      paymentMethod === "tab" &&
      (!this.credit || !member)
    ) {
      throw new PrintServiceError("tab_denied");
    }

    const customerName =
      (input.customerName ?? "").trim() ||
      member?.displayName?.trim() ||
      member?.phone ||
      "";
    if (customerName.length < 1 || customerName.length > 80) {
      throw new PrintServiceError("invalid_input");
    }
    const customerPhone =
      (input.customerPhone ?? "").trim() || member?.phone || null;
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
    } else {
      const estimate = await new EstimatePrintPagesUseCase(
        this.storage,
      ).execute(input.files);
      pageCount = estimate.pageCount;
    }

    const copies = clampCopies(input.copies);
    const rule = await resolvePrintPricingRule(this.pricing, shop.id);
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

    if (paymentMethod === "tab") {
      if (!this.credit || !member) throw new PrintServiceError("tab_denied");
      const decisionNow = new Date();
      const account = await this.credit.findAccount(shop.id, member.id);
      const bills = account
        ? await this.credit.listOpenBills(shop.id, member.id, decisionNow)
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
      customerId: member?.id ?? null,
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
