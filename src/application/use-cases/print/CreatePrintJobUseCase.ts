import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { IPrintJobRepository } from "@/src/application/repositories/IPrintJobRepository";
import type { IPrintFileRepository } from "@/src/application/repositories/IPrintFileRepository";
import type {
  PrintColorMode,
  PrintJobWithFiles,
  PrintPaperSize,
  PrintSided,
} from "@/src/domain/entities";
import { clampCopies, genTrackCode } from "@/src/domain/services/print-job";
import {
  PRINT_MAX_FILES,
  PRINT_MAX_FILE_BYTES,
  belongsToPrintOwner,
  isAllowedPrintContentType,
} from "@/src/application/services/print-media";
import { PrintServiceError, resolvePrintMember } from "./print-member";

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
  files: CreatePrintJobFileInput[];
}

const COLOR_MODES = ["color", "bw"] as const;
const PAPER_SIZES = ["A4", "A3", "A5", "letter"] as const;
const SIDED_OPTIONS = ["single", "double"] as const;

/** Create a print job for a bound member and attach its verified upload keys. */
export class CreatePrintJobUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly jobs: IPrintJobRepository,
    private readonly files: IPrintFileRepository,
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

    const code = await this.uniqueCode();
    const job = await this.jobs.create({
      shopId: shop.id,
      customerId: customer.id,
      code,
      customerName,
      customerPhone,
      copies: clampCopies(input.copies),
      colorMode: input.colorMode,
      paperSize: input.paperSize,
      sided: input.sided,
      note,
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

  private async uniqueCode(): Promise<string> {
    for (let i = 0; i < 10; i++) {
      const code = genTrackCode();
      const existing = await this.jobs.findByCodeWithFiles(code);
      if (!existing) return code;
    }
    throw new PrintServiceError("code_failed");
  }
}
