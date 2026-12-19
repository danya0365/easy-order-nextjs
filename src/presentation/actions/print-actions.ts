"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { container } from "@/src/infrastructure/di/container";
import { requireShopWrite } from "@/src/infrastructure/auth/session";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { getClientIp } from "@/src/presentation/lib/request-ip";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import {
  RequestPrintUploadUrlsUseCase,
  type PrintUploadTarget,
} from "@/src/application/use-cases/print/RequestPrintUploadUrlsUseCase";
import { CreatePrintJobUseCase } from "@/src/application/use-cases/print/CreatePrintJobUseCase";
import { UpdatePrintJobStatusUseCase } from "@/src/application/use-cases/print/UpdatePrintJobStatusUseCase";
import { UpdatePrintModuleSettingsUseCase } from "@/src/application/use-cases/print/UpdatePrintModuleSettingsUseCase";
import {
  PrintServiceError,
  type PrintErrorCode,
} from "@/src/application/use-cases/print/print-member";
import type { PrintJobStatus } from "@/src/domain/entities";
import {
  PRINT_MAX_FILE_BYTES,
  PRINT_MAX_FILES,
} from "@/src/application/services/print-media";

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

const createJobSchema = z.object({
  slug: z.string().min(1).max(120),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(30).optional(),
  copies: z.number().int().min(1).max(999),
  colorMode: z.enum(["color", "bw"]),
  paperSize: z.enum(["A4", "A3", "A5", "letter"]),
  sided: z.enum(["single", "double"]),
  note: z.string().trim().max(300).optional(),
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
): Promise<{ code?: string; error?: string }> {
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
    ).execute({
      ...parsed.data,
      memberToken: token,
    });
    revalidatePath(`/s/${parsed.data.slug}/print`);
    return { code: job.code };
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
