"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireShopWrite } from "@/src/infrastructure/auth/session";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { bahtToSatang } from "@/src/presentation/lib/money";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import {
  RequestPrintUploadUrlsUseCase,
  type PrintUploadTarget,
} from "@/src/application/use-cases/print/RequestPrintUploadUrlsUseCase";
import { CreatePrintJobUseCase } from "@/src/application/use-cases/print/CreatePrintJobUseCase";
import { UpdatePrintJobStatusUseCase } from "@/src/application/use-cases/print/UpdatePrintJobStatusUseCase";
import { UpdatePrintModuleSettingsUseCase } from "@/src/application/use-cases/print/UpdatePrintModuleSettingsUseCase";
import {
  SetPrintPricingUseCase,
} from "@/src/application/use-cases/print/SetPrintPricingUseCase";
import {
  PreviewPrintQuoteUseCase,
  type PreviewPrintQuoteResult,
} from "@/src/application/use-cases/print/PreviewPrintQuoteUseCase";
import { MarkPrintJobPaidUseCase } from "@/src/application/use-cases/print/MarkPrintJobPaidUseCase";
import { AdjustPrintPageCountUseCase } from "@/src/application/use-cases/print/AdjustPrintPageCountUseCase";
import { CreateWalkInPrintJobUseCase } from "@/src/application/use-cases/print/CreateWalkInPrintJobUseCase";
import { GetPrintPaymentInfoUseCase } from "@/src/application/use-cases/print/GetPrintPaymentInfoUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import { renderPromptPayQR } from "@/src/infrastructure/services/promptpay";
import {
  PrintServiceError,
  type PrintErrorCode,
} from "@/src/application/use-cases/print/print-member";
import type {
  PrintJob,
  PrintJobStatus,
  PrintPaymentMethod,
} from "@/src/domain/entities";
import {
  PRINT_MAX_FILE_BYTES,
  PRINT_MAX_FILES,
} from "@/src/application/services/print-media";
import { PRINT_MAX_PAGES } from "@/src/domain/services/print-pricing";

export interface PrintActionState {
  error?: string;
  success?: string;
}

async function printErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("print");
  if (e instanceof PrintServiceError) {
    return t(`errors.${e.code as PrintErrorCode}`);
  }
  return e instanceof Error ? e.message : t("errors.invalid_input");
}

async function guardPrintWrite(shopId: string, actorId: string): Promise<boolean> {
  const rl = await container.rateLimitRepository.hit(
    `print_write:${shopId}:${actorId}`,
    120,
    60 * 60 * 1000,
  );
  return rl.allowed;
}

function earnPointsUseCase() {
  return new EarnPointsFromOrderUseCase(
    container.shopRepository,
    container.loyaltyPointsSettingsRepository,
    container.loyaltyPointsBalanceRepository,
    container.loyaltyPointsTransactionRepository,
  );
}

const requestUploadSchema = z.object({
  slug: z.string().min(1).max(120),
  files: z
    .array(
      z.object({
        fileName: z.string().trim().min(1).max(200),
        contentType: z.string().min(1).max(120),
        sizeBytes: z.number().int().min(1).max(PRINT_MAX_FILE_BYTES),
      }),
    )
    .min(1)
    .max(PRINT_MAX_FILES),
});

/** Customer: request upload URLs for print files (member cookie required). */
export async function requestPrintUploadUrlsAction(input: {
  slug: string;
  files: { fileName: string; contentType: string; sizeBytes: number }[];
}): Promise<{ targets?: PrintUploadTarget[]; error?: string }> {
  const t = await getTranslations("print");
  const parsed = requestUploadSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const token = await getMemberToken(parsed.data.slug);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `print_upload:${parsed.data.slug}:${ip}`,
      60,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const targets = await new RequestPrintUploadUrlsUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.slipStorage,
    ).execute({
      slug: parsed.data.slug,
      memberToken: token,
      files: parsed.data.files,
    });
    return { targets };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

const previewSchema = z.object({
  slug: z.string().min(1).max(120),
  files: z
    .array(
      z.object({
        storageKey: z.string().min(1).max(400),
        contentType: z.string().min(1).max(120),
        fileName: z.string().max(200).optional(),
        sizeBytes: z.number().int().min(1).max(PRINT_MAX_FILE_BYTES).optional(),
      }),
    )
    .min(1)
    .max(PRINT_MAX_FILES),
  copies: z.number().int().min(1).max(999),
  colorMode: z.enum(["color", "bw"]),
  paperSize: z.enum(["A4", "A3", "A5", "letter"]),
  sided: z.enum(["single", "double"]),
  pageCount: z.number().int().min(1).max(PRINT_MAX_PAGES).optional().nullable(),
});

export type PreviewPrintQuoteActionInput = z.infer<typeof previewSchema>;

/** Customer: preview the quote for uploaded files before creating the job. */
export async function previewPrintQuoteAction(
  input: PreviewPrintQuoteActionInput,
): Promise<{ result?: PreviewPrintQuoteResult; error?: string }> {
  const t = await getTranslations("print");
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const token = await getMemberToken(parsed.data.slug);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `print_quote:${parsed.data.slug}:${ip}`,
      90,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const result = await new PreviewPrintQuoteUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printPricingRepository,
      container.slipStorage,
    ).execute({
      slug: parsed.data.slug,
      memberToken: token,
      files: parsed.data.files,
      copies: parsed.data.copies,
      colorMode: parsed.data.colorMode,
      paperSize: parsed.data.paperSize,
      sided: parsed.data.sided,
      pageCount: parsed.data.pageCount,
    });
    return { result };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

const createJobSchema = z.object({
  slug: z.string().min(1).max(120),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(30).optional(),
  copies: z.number().int().min(1).max(999),
  colorMode: z.enum(["color", "bw"]),
  paperSize: z.enum(["A4", "A3", "A5", "letter"]),
  sided: z.enum(["single", "double"]),
  note: z.string().trim().max(300).optional(),
  pageCount: z.number().int().min(1).max(PRINT_MAX_PAGES).optional().nullable(),
  paymentMethod: z.enum(["promptpay_qr", "cash", "tab"]).optional(),
  files: z
    .array(
      z.object({
        storageKey: z.string().min(1).max(400),
        fileName: z.string().trim().min(1).max(200),
        sizeBytes: z.number().int().min(1).max(PRINT_MAX_FILE_BYTES),
        contentType: z.string().min(1).max(120),
      }),
    )
    .min(1)
    .max(PRINT_MAX_FILES),
});

export type CreatePrintJobActionInput = z.infer<typeof createJobSchema>;

/** Customer: create a print job after files have been uploaded. */
export async function createPrintJobAction(
  input: CreatePrintJobActionInput,
): Promise<{
  code?: string;
  jobId?: string;
  priceSatang?: number;
  paymentStatus?: "unpaid" | "paid";
  paymentMethod?: PrintPaymentMethod;
  qrDataUrl?: string;
  error?: string;
}> {
  const t = await getTranslations("print");
  const parsed = createJobSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const token = await getMemberToken(parsed.data.slug);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `print_job:${parsed.data.slug}:${ip}`,
      20,
      60 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const job = await new CreatePrintJobUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
      container.printFileRepository,
      container.printPricingRepository,
      container.slipStorage,
      container.customerCreditRepository,
    ).execute({
      ...parsed.data,
      memberToken: token,
    });

    let current: PrintJob = job;
    if (job.paymentMethod === "tab") {
      current = await new MarkPrintJobPaidUseCase(
        container.shopRepository,
        container.printJobRepository,
        container.orderRepository,
        container.printPricingRepository,
        container.customerCreditRepository,
        earnPointsUseCase(),
      ).execute({
        shopId: job.shopId,
        jobId: job.id,
        paymentMethod: "tab",
        performedBy: null,
      });
    }

    let qrDataUrl: string | undefined;
    if (
      current.paymentStatus === "unpaid" &&
      current.paymentMethod === "promptpay_qr" &&
      current.priceSatang > 0
    ) {
      const shop = await container.shopRepository.findById(current.shopId);
      if (shop?.promptpayTarget) {
        qrDataUrl = await renderPromptPayQR(
          shop.promptpayTarget,
          current.priceSatang,
        );
      }
    }

    revalidatePath(`/s/${parsed.data.slug}/print`);
    revalidatePath(`/s/${parsed.data.slug}/print/jobs`);
    return {
      code: current.code,
      jobId: current.id,
      priceSatang: current.priceSatang,
      paymentStatus: current.paymentStatus,
      paymentMethod: current.paymentMethod ?? undefined,
      qrDataUrl,
    };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

/** Customer: fetch the PromptPay QR data URL for one of their unpaid jobs. */
export async function getPrintPaymentQrAction(input: {
  slug: string;
  jobId: string;
}): Promise<{ qrDataUrl?: string; priceSatang?: number; error?: string }> {
  const t = await getTranslations("print");
  const parsed = z
    .object({ slug: z.string().min(1).max(120), jobId: z.string().min(1) })
    .safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const token = await getMemberToken(parsed.data.slug);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `print_qr:${parsed.data.slug}:${ip}`,
      60,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const { shop, job } = await new GetPrintPaymentInfoUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
    ).execute({
      slug: parsed.data.slug,
      memberToken: token,
      jobId: parsed.data.jobId,
    });
    if (!shop.promptpayTarget) {
      throw new PrintServiceError("promptpay_unavailable");
    }
    const qrDataUrl = await renderPromptPayQR(
      shop.promptpayTarget,
      job.priceSatang,
    );
    return { qrDataUrl, priceSatang: job.priceSatang };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

/** Shop: change a print job status (tenant-scoped). */
export async function updatePrintJobStatusAction(
  jobId: string,
  status: PrintJobStatus,
): Promise<PrintActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const parsed = z
      .object({
        jobId: z.string().min(1),
        status: z.enum([
          "received",
          "printing",
          "ready",
          "completed",
          "cancelled",
        ]),
      })
      .parse({ jobId, status });
    const job = await new UpdatePrintJobStatusUseCase(
      container.shopRepository,
      container.printJobRepository,
    ).execute({
      jobId: parsed.jobId,
      shopId,
      status: parsed.status,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printJobStatusChanged,
      targetType: "print_job",
      targetId: job.id,
      shopId,
      ip: await getClientIp(),
      metadata: { status: job.status },
    });
    revalidatePath("/shop/print");
    return { success: "saved" };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

/** Shop: confirm receipt of payment for a print job (creates/links the order). */
export async function markPrintJobPaidAction(
  jobId: string,
  paymentMethod: PrintPaymentMethod,
): Promise<PrintActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const parsed = z
      .object({
        jobId: z.string().min(1),
        paymentMethod: z.enum(["promptpay_qr", "cash", "tab"]),
      })
      .parse({ jobId, paymentMethod });
    const ip = await getClientIp();
    const guard = await container.sensitiveActionGuard.check({
      key: `print_paid:${shopId}:${ip}`,
      limit: 120,
      windowMs: 10 * 60_000,
      shopId,
      ip,
      alertTitle: "⚠️ ยืนยันรับชำระงานพิมพ์ถี่ผิดปกติ",
      alertBody: "มีการยืนยันชำระเงินงานพิมพ์หลายครั้งในเวลาสั้น ๆ",
    });
    if (!guard.allowed) {
      const t = await getTranslations("print");
      return { error: t("errors.rate_limited") };
    }
    const job = await new MarkPrintJobPaidUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.orderRepository,
      container.printPricingRepository,
      container.customerCreditRepository,
      earnPointsUseCase(),
    ).execute({
      shopId,
      jobId: parsed.jobId,
      paymentMethod: parsed.paymentMethod,
      performedBy: actor.id,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printJobPaid,
      targetType: "print_job",
      targetId: job.id,
      shopId,
      ip,
      metadata: {
        code: job.code,
        priceSatang: job.priceSatang,
        paymentMethod: job.paymentMethod,
        orderId: job.orderId,
      },
    });
    const shop = await container.shopRepository.findById(shopId);
    revalidatePath("/shop/print");
    if (shop) {
      revalidatePath(`/s/${shop.slug}/print`);
      revalidatePath(`/s/${shop.slug}/print/jobs`);
    }
    return { success: "saved" };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

/** Shop: correct a job's page count before printing (re-quotes the price). */
export async function adjustPrintPageCountAction(
  jobId: string,
  pageCount: number,
): Promise<PrintActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const parsed = z
      .object({
        jobId: z.string().min(1),
        pageCount: z.number().int().min(1).max(PRINT_MAX_PAGES),
      })
      .parse({ jobId, pageCount });
    if (!(await guardPrintWrite(shopId, actor.id))) {
      const t = await getTranslations("print");
      return { error: t("errors.rate_limited") };
    }
    const before = await container.printJobRepository.findById(parsed.jobId);
    const res = await new AdjustPrintPageCountUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.printPricingRepository,
    ).execute({
      shopId,
      jobId: parsed.jobId,
      pageCount: parsed.pageCount,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printPageCountAdjusted,
      targetType: "print_job",
      targetId: res.job.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        code: res.job.code,
        pageCountBefore:
          before && before.shopId === shopId ? before.pageCount : null,
        pageCountAfter: res.job.pageCount,
        priceSatangBefore:
          before && before.shopId === shopId ? before.priceSatang : null,
        priceSatangAfter: res.job.priceSatang,
      },
    });
    revalidatePath("/shop/print");
    return { success: "saved" };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

const walkInSchema = z.object({
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().max(30).optional(),
  copies: z.number().int().min(1).max(999),
  colorMode: z.enum(["color", "bw"]),
  paperSize: z.enum(["A4", "A3", "A5", "letter"]),
  sided: z.enum(["single", "double"]),
  pageCount: z.number().int().min(1).max(PRINT_MAX_PAGES),
  note: z.string().trim().max(300).optional(),
  paymentMethod: z.enum(["promptpay_qr", "cash"]).optional(),
});

export type CreateWalkInPrintJobActionInput = z.infer<typeof walkInSchema>;

/** Shop: create a walk-in print job at the counter. */
export async function createWalkInPrintJobAction(
  input: CreateWalkInPrintJobActionInput,
): Promise<PrintActionState & { code?: string; priceSatang?: number }> {
  const t = await getTranslations("print");
  const parsed = walkInSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardPrintWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const job = await new CreateWalkInPrintJobUseCase(
      container.shopRepository,
      container.printJobRepository,
      container.printPricingRepository,
    ).execute({
      shopId,
      ...parsed.data,
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printJobCreated,
      targetType: "print_job",
      targetId: job.id,
      shopId,
      ip: await getClientIp(),
      metadata: {
        code: job.code,
        pageCount: job.pageCount,
        priceSatang: job.priceSatang,
        paymentMethod: job.paymentMethod,
        walkIn: true,
      },
    });
    revalidatePath("/shop/print");
    return { success: "saved", code: job.code, priceSatang: job.priceSatang };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

const pricingSchema = z.object({
  bwPriceBaht: z.number().finite().min(0).max(1000),
  colorPriceBaht: z.number().finite().min(0).max(1000),
  a3SurchargeBaht: z.number().finite().min(0).max(1000),
  a5SurchargeBaht: z.number().finite().min(0).max(1000),
  letterSurchargeBaht: z.number().finite().min(0).max(1000),
  doubleSidedDiscountPercent: z.number().int().min(0).max(100),
  minimumChargeBaht: z.number().finite().min(0).max(100_000),
});

export type PrintPricingFormInput = z.infer<typeof pricingSchema>;

/** Shop: save per-shop print pricing rates. */
export async function setPrintPricingAction(
  input: PrintPricingFormInput,
): Promise<PrintActionState> {
  const t = await getTranslations("print");
  const parsed = pricingSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const { actor, shopId } = await requireShopWrite();
    if (!(await guardPrintWrite(shopId, actor.id))) {
      return { error: t("errors.rate_limited") };
    }
    const p = parsed.data;
    const rule = await new SetPrintPricingUseCase(
      container.printPricingRepository,
    ).execute({
      shopId,
      bwPriceSatangPerPage: bahtToSatang(p.bwPriceBaht),
      colorPriceSatangPerPage: bahtToSatang(p.colorPriceBaht),
      a3SurchargeSatang: bahtToSatang(p.a3SurchargeBaht),
      a5SurchargeSatang: bahtToSatang(p.a5SurchargeBaht),
      letterSurchargeSatang: bahtToSatang(p.letterSurchargeBaht),
      doubleSidedDiscountPercent: p.doubleSidedDiscountPercent,
      minimumChargeSatang: bahtToSatang(p.minimumChargeBaht),
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printPricingUpdated,
      targetType: "print_pricing",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: {
        bwPriceSatangPerPage: rule.bwPriceSatangPerPage,
        colorPriceSatangPerPage: rule.colorPriceSatangPerPage,
        a3SurchargeSatang: rule.a3SurchargeSatang,
        doubleSidedDiscountPercent: rule.doubleSidedDiscountPercent,
        minimumChargeSatang: rule.minimumChargeSatang,
      },
    });
    revalidatePath("/shop/print");
    revalidatePath("/shop/print/settings");
    return { success: "saved" };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}

/** Shop: toggle the print module (requires admin allow). */
export async function updatePrintModuleAction(
  _prev: PrintActionState,
  formData: FormData,
): Promise<PrintActionState> {
  try {
    const { actor, shopId } = await requireShopWrite();
    const shop = await new UpdatePrintModuleSettingsUseCase(
      container.shopRepository,
    ).execute(shopId, {
      printEnabled: formData.get("printEnabled") === "on",
    });
    await container.auditLogger.record({
      actorUserId: actor.id,
      actorRole: actor.role,
      action: AUDIT_ACTIONS.printModuleUpdated,
      targetType: "shop",
      targetId: shopId,
      shopId,
      ip: await getClientIp(),
      metadata: { printEnabled: shop.printEnabled },
    });
    revalidatePath("/shop/settings");
    revalidatePath("/shop/print");
    revalidatePath(`/s/${shop.slug}`);
    return { success: "saved" };
  } catch (e) {
    return { error: await printErrorMessage(e) };
  }
}
