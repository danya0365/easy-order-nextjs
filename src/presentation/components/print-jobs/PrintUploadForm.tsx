"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileUp,
  Plus,
  Trash2,
} from "lucide-react";

import {
  createPrintJobAction,
  previewPrintQuoteAction,
  requestPrintUploadUrlsAction,
} from "@/src/presentation/actions/print-actions";
import {
  createKioskPrintJobAction,
  previewKioskPrintQuoteAction,
  requestKioskPrintUploadUrlsAction,
} from "@/src/presentation/actions/kiosk-print-actions";
import type { PreviewPrintQuoteResult } from "@/src/application/use-cases/print/PreviewPrintQuoteUseCase";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Card } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import { satangToBaht } from "@/src/presentation/lib/money";

const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.xls,.xlsx,.ppt,.pptx,application/pdf,image/png,image/jpeg,image/webp,image/heic,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation";

type ColorMode = "color" | "bw";
type PaperSize = "A4" | "A3" | "A5" | "letter";
type Sided = "single" | "double";
type PaymentMethod = "cash" | "promptpay_qr" | "tab";
type PrintStep = 1 | 2 | 3;

const TOTAL_STEPS = 3;

interface UploadedFile {
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

interface CreatedJob {
  code: string;
  priceSatang: number;
  paymentStatus: "unpaid" | "paid";
  paymentMethod?: PaymentMethod;
  qrDataUrl?: string;
}

const chipBase =
  "rounded-full border px-3.5 py-1.5 text-sm font-medium transition disabled:opacity-60";

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PrintUploadForm({
  slug,
  defaultName,
  defaultPhone,
  variant = "customer",
  hasPromptpay = true,
  tabOption = null,
}: {
  slug: string;
  defaultName: string;
  defaultPhone: string;
  /**
   * "customer" = member's own device at /s/[slug]/print;
   * "kiosk" = shared shop device at /kiosk/print (the server action resolves
   * the shop from the kiosk session and gates tab to the bound member).
   */
  variant?: "customer" | "kiosk";
  hasPromptpay?: boolean;
  tabOption?: { dueLabel: string } | null;
}) {
  const t = useTranslations("print");
  const toast = useToast();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<PrintStep>(1);
  const [files, setFiles] = useState<File[]>([]);
  const [uploaded, setUploaded] = useState<UploadedFile[] | null>(null);
  const [customerName, setCustomerName] = useState(defaultName);
  const [customerPhone, setCustomerPhone] = useState(defaultPhone);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("bw");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [sided, setSided] = useState<Sided>("single");
  const [note, setNote] = useState("");
  const [pageCountOverride, setPageCountOverride] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    variant === "kiosk" && hasPromptpay ? "promptpay_qr" : "cash",
  );
  const [quote, setQuote] = useState<PreviewPrintQuoteResult | null>(null);
  const [quoteSpecKey, setQuoteSpecKey] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedJob | null>(null);

  const specKey = JSON.stringify({
    files: files.map((f) => `${f.name}:${f.size}`),
    copies,
    colorMode,
    paperSize,
    sided,
    pageCountOverride: pageCountOverride.trim(),
  });
  const quoteFresh = quote !== null && quoteSpecKey === specKey;
  const quoteUsable =
    quoteFresh && quote !== null && quote.pageCount > 0 && !pending;

  const steps = [
    { id: "upload", label: t("stepUpload") },
    { id: "options", label: t("stepOptions") },
    { id: "confirm", label: t("stepConfirm") },
  ];

  function goToStep(next: PrintStep) {
    setError(null);
    setStep(next);
  }

  function invalidateQuote() {
    setQuote(null);
    setQuoteSpecKey(null);
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const incoming = Array.from(list);
    for (const f of incoming) {
      if (f.size > MAX_FILE_BYTES) {
        setError(t("errors.file_size"));
        continue;
      }
      setFiles((prev) => {
        if (prev.length >= MAX_FILES) return prev;
        return [...prev, f];
      });
    }
    setUploaded(null);
    invalidateQuote();
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setUploaded(null);
    invalidateQuote();
  }

  async function ensureUploaded(): Promise<UploadedFile[]> {
    if (uploaded) return uploaded;
    const req = await (variant === "kiosk"
      ? requestKioskPrintUploadUrlsAction({
          files: files.map((f) => ({
            fileName: f.name,
            contentType: f.type || "application/octet-stream",
            sizeBytes: f.size,
          })),
        })
      : requestPrintUploadUrlsAction({
          slug,
          files: files.map((f) => ({
            fileName: f.name,
            contentType: f.type || "application/octet-stream",
            sizeBytes: f.size,
          })),
        }));
    if (req.error || !req.targets) {
      throw new Error(req.error ?? t("errors.invalid_input"));
    }

    const total = req.targets.length;
    for (let i = 0; i < total; i++) {
      setProgress(t("uploading", { done: i + 1, total }));
      const target = req.targets[i];
      const file = files[i];
      const res = await fetch(target.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": target.contentType },
        body: file,
      });
      if (!res.ok) {
        throw new Error(t("errors.invalid_input"));
      }
    }
    const result = req.targets.map((target, i) => ({
      storageKey: target.storageKey,
      fileName: target.fileName,
      contentType: target.contentType,
      sizeBytes: files[i].size,
    }));
    setUploaded(result);
    return result;
  }

  function parsePageOverride(): number | null | "invalid" {
    const raw = pageCountOverride.trim();
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) return "invalid";
    return n;
  }

  async function onPreviewQuote() {
    setError(null);
    if (files.length === 0) {
      setError(t("selectFilesFirst"));
      return;
    }
    const override = parsePageOverride();
    if (override === "invalid") {
      setError(t("errors.invalid_input"));
      return;
    }
    setPending(true);
    try {
      const uploadedFiles = await ensureUploaded();
      setProgress(t("quoteCalculating"));
      const previewInput = {
        files: uploadedFiles.map((f) => ({
          storageKey: f.storageKey,
          contentType: f.contentType,
          fileName: f.fileName,
          sizeBytes: f.sizeBytes,
        })),
        copies,
        colorMode,
        paperSize,
        sided,
        pageCount: override,
      };
      const res =
        variant === "kiosk"
          ? await previewKioskPrintQuoteAction(previewInput)
          : await previewPrintQuoteAction({ slug, ...previewInput });
      if (res.error || !res.result) {
        throw new Error(res.error ?? t("errors.invalid_input"));
      }
      setQuote(res.result);
      setQuoteSpecKey(specKey);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("errors.invalid_input");
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  async function onConfirmCreate() {
    setError(null);
    if (!quote || !quoteFresh || quote.pageCount < 1) {
      setError(t("pageCountUnknown"));
      return;
    }
    if (!uploaded) return;
    setPending(true);
    try {
      setProgress(t("creating"));
      const createInput = {
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        copies,
        colorMode,
        paperSize,
        sided,
        note: note.trim() || undefined,
        pageCount: quote.pageCount,
        paymentMethod,
        files: uploaded.map((f) => ({
          storageKey: f.storageKey,
          fileName: f.fileName,
          sizeBytes: f.sizeBytes,
          contentType: f.contentType,
        })),
      };
      const res =
        variant === "kiosk"
          ? await createKioskPrintJobAction(createInput)
          : await createPrintJobAction({ slug, ...createInput });
      if (res.error || !res.code) {
        throw new Error(res.error ?? t("errors.invalid_input"));
      }
      setCreated({
        code: res.code,
        priceSatang: res.priceSatang ?? quote.quote.totalSatang,
        paymentStatus: res.paymentStatus ?? "unpaid",
        paymentMethod: res.paymentMethod ?? paymentMethod,
        qrDataUrl: res.qrDataUrl,
      });
      setFiles([]);
      setUploaded(null);
      invalidateQuote();
      setPageCountOverride("");
      setNote("");
      setStep(1);
      toast.success(t("successTitle"));
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t("errors.invalid_input");
      setError(message);
      toast.error(message);
    } finally {
      setPending(false);
      setProgress(null);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (step !== 3 || pending) return;
    void onConfirmCreate();
  }

  if (created) {
    return (
      <Card>
        <div className="mb-4 flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-600" />
          <h2 className="text-lg font-semibold text-foreground">
            {t("successTitle")}
          </h2>
        </div>
        <p className="text-sm text-foreground">
          {created.paymentStatus === "paid"
            ? t("successDesc", { code: created.code })
            : t("successUnpaidDesc", {
                code: created.code,
                price: satangToBaht(created.priceSatang),
              })}
        </p>
        <p className="mt-2 text-sm font-semibold text-foreground">
          {t("priceLabel")}: {satangToBaht(created.priceSatang)}{" "}
          {t("priceUnitBaht")}
          {" · "}
          {created.paymentStatus === "paid"
            ? t("paymentStatusPaid")
            : t("paymentStatusUnpaid")}
        </p>
        {created.qrDataUrl && (
          <div className="mt-4 flex flex-col items-center gap-2 rounded-xl bg-muted-surface/60 p-4 text-center">
            <p className="text-sm font-medium text-foreground">
              {t("paymentQrTitle")}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR generated per request */}
            <img
              src={created.qrDataUrl}
              alt={t("paymentQrTitle")}
              className="size-48 rounded-lg bg-white p-2"
            />
            <p className="text-xs text-muted">
              {t("paymentQrHint", {
                price: satangToBaht(created.priceSatang),
              })}
            </p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {variant !== "kiosk" && (
            <Link
              href={`/s/${slug}/print/jobs`}
              className="inline-flex items-center justify-center rounded-full bg-brand-500 px-4 py-2.5 text-sm font-medium text-on-brand transition hover:bg-brand-600"
            >
              {t("viewJobs")}
            </Link>
          )}
          <Button variant="outline" onClick={() => setCreated(null)}>
            <Plus className="size-4" />
            {t("anotherJob")}
          </Button>
        </div>
      </Card>
    );
  }

  const paymentOptions: {
    value: PaymentMethod;
    label: string;
    hint: string;
  }[] = [
    { value: "cash", label: t("paymentCash"), hint: t("paymentCashHint") },
    ...(variant !== "kiosk" || hasPromptpay
      ? [
          {
            value: "promptpay_qr" as const,
            label: t("paymentPromptPay"),
            hint: t("paymentPromptPayHint"),
          },
        ]
      : []),
    ...(variant !== "kiosk" || tabOption
      ? [
          {
            value: "tab" as const,
            label: t("paymentTab"),
            hint: t("paymentTabHint"),
          },
        ]
      : []),
  ];

  return (
    <Card className="flex flex-col gap-4">
      <nav aria-label={t("stepNavAria")} className="flex flex-col gap-2">
        <p className="text-xs font-medium text-foreground sm:hidden">
          {t("stepOf", { current: step, total: TOTAL_STEPS })} ·{" "}
          {steps[step - 1].label}
        </p>
        <ol className="flex items-stretch gap-1.5">
          {steps.map((item, index) => {
            const stepNo = (index + 1) as PrintStep;
            const active = step === stepNo;
            const done = step > stepNo;
            return (
              <li
                key={item.id}
                aria-current={active ? "step" : undefined}
                className="flex min-w-0 flex-1 flex-col gap-1"
              >
                <span
                  className={cn(
                    "h-1 rounded-full",
                    done
                      ? "bg-brand-300"
                      : active
                        ? "bg-brand-500"
                        : "bg-muted-surface",
                  )}
                />
                <span
                  className={cn(
                    "hidden truncate text-xs font-medium sm:block",
                    active ? "text-foreground" : "text-muted",
                  )}
                >
                  {index + 1}. {item.label}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {step === 1 && (
          <div className="flex flex-col gap-3">
            <input
              ref={fileInputRef}
              id="print-files"
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => addFiles(e.target.files)}
              disabled={pending}
            />
            <label
              htmlFor="print-files"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted-surface/40 px-4 py-6 text-center text-sm text-muted transition hover:border-brand-400 hover:text-foreground"
            >
              <FileUp className="size-7 text-brand-500" />
              <span className="font-medium text-foreground">
                {t("chooseFiles")}
              </span>
              <span className="text-xs">{t("uploadHint")}</span>
            </label>

            {files.length === 0 ? (
              <p className="text-sm text-muted">{t("emptyFiles")}</p>
            ) : (
              <>
                <p className="text-sm font-medium text-foreground">
                  {t("filesSelected", { count: files.length })}
                </p>
                <ul className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto">
                  {files.map((f, i) => (
                    <li
                      key={`${f.name}-${i}`}
                      className="flex items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate text-foreground">
                        {f.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted">
                        {formatSize(f.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFile(i)}
                        disabled={pending}
                        aria-label={`${t("removeFile")} ${f.name}`}
                        className="shrink-0 rounded-full p-1.5 text-muted transition hover:bg-muted-surface hover:text-error"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label={t("copiesLabel")}
                htmlFor="print-copies"
                hint={t("copiesHint")}
              >
                <Input
                  id="print-copies"
                  type="number"
                  min={1}
                  max={999}
                  value={copies}
                  onChange={(e) => {
                    setCopies(
                      Math.max(1, Math.min(999, Number(e.target.value) || 1)),
                    );
                    invalidateQuote();
                  }}
                  disabled={pending}
                  className="w-28"
                />
              </FormField>
              <FormField
                label={t("pageCountLabel")}
                htmlFor="print-page-count"
                hint={t("pageCountHint")}
              >
                <Input
                  id="print-page-count"
                  type="number"
                  min={1}
                  max={10000}
                  value={pageCountOverride}
                  onChange={(e) => {
                    setPageCountOverride(e.target.value);
                    invalidateQuote();
                  }}
                  placeholder={
                    quote?.detectedPageCount
                      ? String(quote.detectedPageCount)
                      : t("pageCountManual")
                  }
                  disabled={pending}
                  className="w-28"
                />
              </FormField>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">
                {t("colorLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["bw", t("bw")],
                    ["color", t("color")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={colorMode === value}
                    onClick={() => {
                      setColorMode(value);
                      invalidateQuote();
                    }}
                    disabled={pending}
                    className={cn(
                      chipBase,
                      colorMode === value
                        ? "border-brand-500 bg-brand-500 text-on-brand"
                        : "border-border bg-card text-foreground hover:border-brand-300",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">
                {t("paperLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {(["A4", "A3", "A5", "letter"] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={paperSize === size}
                    onClick={() => {
                      setPaperSize(size);
                      invalidateQuote();
                    }}
                    disabled={pending}
                    className={cn(
                      chipBase,
                      paperSize === size
                        ? "border-brand-500 bg-brand-500 text-on-brand"
                        : "border-border bg-card text-foreground hover:border-brand-300",
                    )}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">
                {t("sidedLabel")}
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["single", t("single")],
                    ["double", t("double")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sided === value}
                    onClick={() => {
                      setSided(value);
                      invalidateQuote();
                    }}
                    disabled={pending}
                    className={cn(
                      chipBase,
                      sided === value
                        ? "border-brand-500 bg-brand-500 text-on-brand"
                        : "border-border bg-card text-foreground hover:border-brand-300",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <FormField label={t("noteLabel")} htmlFor="print-note">
              <Textarea
                id="print-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder={t("notePlaceholder")}
                disabled={pending}
              />
            </FormField>

            <div className="rounded-xl border border-border bg-muted-surface/30 p-3">
              <p className="text-sm font-medium text-foreground">
                {t("quoteTitle")}
              </p>
              {!quote ? (
                <p className="mt-1 text-sm text-muted">
                  {t("quoteEmptyHint")}
                </p>
              ) : (
                <div
                  className={cn(
                    "mt-2 flex flex-col gap-2 text-sm transition",
                    !quoteFresh && "opacity-60",
                  )}
                >
                  {quote.manualRequired && (
                    <p className="rounded-lg bg-warning-surface px-3 py-2 text-warning">
                      {t("pageCountUnknown")}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">{t("pagesLabel")}</span>
                    <span className="font-medium text-foreground">
                      {quote.pageCount > 0
                        ? quote.pageCount
                        : t("pageCountManual")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">
                      {t("quoteUnit", {
                        units: quote.quote.billableUnits,
                        rate: satangToBaht(quote.quote.ratePerPageSatang),
                      })}
                    </span>
                    <span className="text-foreground">
                      {satangToBaht(quote.quote.baseSatang)}
                    </span>
                  </div>
                  {quote.quote.paperSurchargeSatang > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted">{t("quotePaper")}</span>
                      <span className="text-foreground">
                        {satangToBaht(quote.quote.paperSurchargeSatang)}
                      </span>
                    </div>
                  )}
                  {quote.quote.doubleSidedDiscountSatang > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted">{t("quoteDiscount")}</span>
                      <span className="text-foreground">
                        -{satangToBaht(quote.quote.doubleSidedDiscountSatang)}
                      </span>
                    </div>
                  )}
                  {quote.quote.minimumApplied && (
                    <p className="text-xs text-muted">
                      {t("quoteMinimumApplied")}
                    </p>
                  )}
                  <div className="mt-1 flex items-center justify-between gap-2 border-t border-border pt-2 text-base font-bold text-foreground">
                    <span>{t("quoteTotal")}</span>
                    <span>
                      {satangToBaht(quote.quote.totalSatang)}{" "}
                      {t("priceUnitBaht")}
                    </span>
                  </div>
                  {!quoteFresh && (
                    <p className="text-xs text-warning">
                      {t("quoteStale")}
                    </p>
                  )}
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                loading={pending}
                disabled={files.length === 0 || pending}
                onClick={onPreviewQuote}
              >
                {progress ?? t("quotePreview")}
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-4">
            <div className="rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm">
              <p className="font-medium text-foreground">
                {t("reviewTitle")}
              </p>
              <p className="mt-1 text-foreground">
                {t("reviewFiles", { count: files.length })}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {t("jobSpecs", {
                  copies,
                  color: colorMode === "bw" ? t("bw") : t("color"),
                  paper: paperSize,
                  sided: sided === "single" ? t("single") : t("double"),
                })}
              </p>
              {note.trim() && (
                <p className="mt-1 text-xs text-muted">
                  {t("noteLabel")}: {note.trim()}
                </p>
              )}
              {quote && (
                <p className="mt-2 flex items-center justify-between gap-2 border-t border-brand-200 pt-2 text-base font-bold text-foreground">
                  <span>{t("quoteTotal")}</span>
                  <span>
                    {satangToBaht(quote.quote.totalSatang)}{" "}
                    {t("priceUnitBaht")}
                  </span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label={t("nameLabel")} htmlFor="print-customer-name">
                <Input
                  id="print-customer-name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  maxLength={80}
                  required={variant !== "kiosk" || paymentMethod !== "tab"}
                  disabled={pending}
                />
              </FormField>
              <FormField
                label={t("phoneLabel")}
                htmlFor="print-customer-phone"
              >
                <Input
                  id="print-customer-phone"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  maxLength={30}
                  inputMode="tel"
                  disabled={pending}
                />
              </FormField>
            </div>

            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">
                {t("paymentLabel")}
              </p>
              <div className="flex flex-col gap-2">
                {paymentOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={paymentMethod === opt.value}
                    onClick={() => setPaymentMethod(opt.value)}
                    disabled={pending}
                    className={cn(
                      "rounded-xl border px-3.5 py-2.5 text-left transition",
                      paymentMethod === opt.value
                        ? "border-brand-500 bg-brand-50"
                        : "border-border bg-card hover:border-brand-300",
                    )}
                  >
                    <span className="block text-sm font-medium text-foreground">
                      {opt.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {opt.hint}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-error-surface px-4 py-3 text-sm text-error"
          >
            {error}
          </p>
        )}

        {step === 1 && (
          <div className="flex justify-end">
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={files.length === 0 || pending}
              onClick={() => goToStep(2)}
            >
              {t("next")}
              <ArrowRight className="size-4" />
            </Button>
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={pending}
              onClick={() => goToStep(1)}
            >
              <ArrowLeft className="size-4" />
              {t("back")}
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={!quoteUsable}
              onClick={() => goToStep(3)}
            >
              {t("next")}
              <ArrowRight className="size-4" />
            </Button>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={pending}
              onClick={() => goToStep(2)}
            >
              <ArrowLeft className="size-4" />
              {t("back")}
            </Button>
            <Button
              type="submit"
              loading={pending}
              className="w-full sm:w-auto"
              disabled={!quoteFresh || !quote || quote.pageCount < 1}
            >
              {progress ?? t("confirmCreate")}
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}
