"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireKioskShop } from "@/src/infrastructure/auth/kiosk";
import { assertShopActive } from "@/src/infrastructure/auth/billing-guard";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { renderPromptPayQR } from "@/src/infrastructure/services/promptpay";
import {
  CreateKioskPrintJobUseCase,
  PreviewKioskPrintQuoteUseCase,
  RequestKioskPrintUploadUrlsUseCase,
} from "@/src/application/use-cases/print/KioskPrintUseCases";
import type { PrintUploadTarget } from "@/src/application/use-cases/print/RequestPrintUploadUrlsUseCase";
import type { PreviewPrintQuoteResult } from "@/src/application/use-cases/print/PreviewPrintQuoteUseCase";
import { MarkPrintJobPaidUseCase } from "@/src/application/use-cases/print/MarkPrintJobPaidUseCase";
import { EarnPointsFromOrderUseCase } from "@/src/application/use-cases/loyalty/EarnPointsFromOrderUseCase";
import {
  PrintServiceError,
  type PrintErrorCode,
} from "@/src/application/use-cases/print/print-member";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import {
  PRINT_MAX_FILE_BYTES,
  PRINT_MAX_FILES,
} from "@/src/application/services/print-media";
import { PRINT_MAX_PAGES } from "@/src/domain/services/print-pricing";
import type {
  PrintJob,
  PrintPaymentMethod,
} from "@/src/domain/entities";
import { getClientIp } from "@/src/presentation/lib/request-ip";

async function kioskPrintErrorMessage(e: unknown): Promise<string> {
  const t = await getTranslations("print");
  if (e instanceof PrintServiceError) {
    return t(`errors.${e.code as PrintErrorCode}`);
  }
  return e instanceof Error ? e.message : t("errors.invalid_input");
}

function earnPointsUseCase() {
  return new EarnPointsFromOrderUseCase(
    container.shopRepository,
    container.loyaltyPointsSettingsRepository,
    container.loyaltyPointsBalanceRepository,
    container.loyaltyPointsTransactionRepository,
  );
}

const filesSchema = z
  .array(
    z.object({
      fileName: z.string().trim().min(1).max(200),
      contentType: z.string().min(1).max(120),
      sizeBytes: z.number().int().min(1).max(PRINT_MAX_FILE_BYTES),
    }),
  )
  .min(1)
  .max(PRINT_MAX_FILES);

const requestUploadSchema = z.object({ files: filesSchema });

/** Kiosk device: issue upload URLs under the reserved shop kiosk owner. */
export async function requestKioskPrintUploadUrlsAction(input: {
  files: { fileName: string; contentType: string; sizeBytes: number }[];
}): Promise<{ targets?: PrintUploadTarget[]; error?: string }> {
  const t = await getTranslations("print");
  const parsed = requestUploadSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `kiosk_print_upload:${shopId}:${ip}`,
      60,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const targets = await new RequestKioskPrintUploadUrlsUseCase(
      container.shopRepository,
      container.slipStorage,
    ).execute({ shopId, files: parsed.data.files });
    return { targets };
  } catch (e) {
    return { error: await kioskPrintErrorMessage(e) };
  }
}

const previewSchema = z.object({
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

export type PreviewKioskPrintQuoteActionInput = z.infer<typeof previewSchema>;

/** Kiosk device: preview the quote for its uploaded files. */
export async function previewKioskPrintQuoteAction(
  input: PreviewKioskPrintQuoteActionInput,
): Promise<{ result?: PreviewPrintQuoteResult; error?: string }> {
  const t = await getTranslations("print");
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { error: t("errors.invalid_input") };
  try {
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);
    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `kiosk_print_quote:${shopId}:${ip}`,
      90,
      10 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };
    const result = await new PreviewKioskPrintQuoteUseCase(
      container.shopRepository,
      container.printPricingRepository,
      container.slipStorage,
    ).execute({ shopId, ...parsed.data });
    return { result };
  } catch (e) {
    return { error: await kioskPrintErrorMessage(e) };
  }
}

const createJobSchema = z.object({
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

export type CreateKioskPrintJobActionInput = z.infer<typeof createJobSchema>;

/**
 * Kiosk device: create a walk-in print job, charge the bound member's tab when
 * selected, and return the PromptPay QR when the chosen method is unpaid QR.
 * Money is priced server-side from the shop's DB pricing rules.
 */
export async function createKioskPrintJobAction(
  input: CreateKioskPrintJobActionInput,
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
    const shopId = await requireKioskShop();
    await assertShopActive(shopId);
    const shop = await container.shopRepository.findById(shopId);
    if (!shop) return { error: t("errors.not_found") };

    const ip = await getClientIp();
    const rl = await container.rateLimitRepository.hit(
      `kiosk_print_job:${shopId}:${ip}`,
      20,
      60 * 60 * 1000,
    );
    if (!rl.allowed) return { error: t("errors.rate_limited") };

    const method = parsed.data.paymentMethod ?? "cash";
    // Tab identity comes ONLY from the device's bound member cookie; ignore
    // any typed walk-in name/phone when billing a member's credit line.
    const memberToken =
      method === "tab" ? await getMemberToken(shop.slug) : null;
    const job = await new CreateKioskPrintJobUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.printJobRepository,
      container.printFileRepository,
      container.printPricingRepository,
      container.slipStorage,
      container.customerCreditRepository,
    ).execute({
      shopId: shop.id,
      memberToken,
      customerName: method === "tab" ? null : parsed.data.customerName ?? null,
      customerPhone: method === "tab" ? null : parsed.data.customerPhone ?? null,
      copies: parsed.data.copies,
      colorMode: parsed.data.colorMode,
      paperSize: parsed.data.paperSize,
      sided: parsed.data.sided,
      note: parsed.data.note ?? null,
      pageCount: parsed.data.pageCount ?? null,
      paymentMethod: method,
      files: parsed.data.files,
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
      current.priceSatang > 0 &&
      shop.promptpayTarget
    ) {
      qrDataUrl = await renderPromptPayQR(
        shop.promptpayTarget,
        current.priceSatang,
      );
    }

    await container.auditLogger.record({
      actorUserId: null,
      actorRole: null,
      action: AUDIT_ACTIONS.printJobCreated,
      targetType: "print_job",
      targetId: current.id,
      shopId: shop.id,
      ip,
      metadata: {
        kiosk: true,
        paymentMethod: current.paymentMethod,
        priceSatang: current.priceSatang,
        pageCount: current.pageCount,
      },
    });
    if (job.paymentMethod === "tab") {
      await container.auditLogger.record({
        actorUserId: null,
        actorRole: null,
        action: AUDIT_ACTIONS.printJobPaid,
        targetType: "print_job",
        targetId: current.id,
        shopId: shop.id,
        ip,
        metadata: { kiosk: true, paymentMethod: "tab" },
      });
    }

    revalidatePath("/shop/print");
    return {
      code: current.code,
      jobId: current.id,
      priceSatang: current.priceSatang,
      paymentStatus: current.paymentStatus,
      paymentMethod: current.paymentMethod ?? undefined,
      qrDataUrl,
    };
  } catch (e) {
    return { error: await kioskPrintErrorMessage(e) };
  }
}
