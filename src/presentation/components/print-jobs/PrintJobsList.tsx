"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download, FileText, QrCode } from "lucide-react";

import type { PrintJobStatus, PrintJobWithFiles } from "@/src/domain/entities";
import { getPrintPaymentQrAction } from "@/src/presentation/actions/print-actions";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";

export const PRINT_STATUS_TONE: Record<
  PrintJobStatus,
  "neutral" | "brand" | "warning" | "success" | "danger"
> = {
  received: "brand",
  printing: "warning",
  ready: "success",
  completed: "neutral",
  cancelled: "danger",
};

export const PRINT_STATUS_KEY: Record<
  PrintJobStatus,
  | "statusReceived"
  | "statusPrinting"
  | "statusReady"
  | "statusCompleted"
  | "statusCancelled"
> = {
  received: "statusReceived",
  printing: "statusPrinting",
  ready: "statusReady",
  completed: "statusCompleted",
  cancelled: "statusCancelled",
};

export function PrintJobsList({
  jobs,
  showCustomer = false,
  slug,
}: {
  jobs: PrintJobWithFiles[];
  showCustomer?: boolean;
  slug?: string;
}) {
  const t = useTranslations("print");
  const toast = useToast();
  const [qrByJob, setQrByJob] = useState<Record<string, string>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);

  async function loadQr(jobId: string) {
    if (!slug) return;
    setLoadingId(jobId);
    try {
      const res = await getPrintPaymentQrAction({ slug, jobId });
      if (res.error || !res.qrDataUrl) {
        toast.error(res.error ?? t("errors.invalid_input"));
        return;
      }
      setQrByJob((prev) => ({ ...prev, [jobId]: res.qrDataUrl! }));
    } finally {
      setLoadingId(null);
    }
  }

  if (jobs.length === 0) {
    return (
      <Card>
        <p className="py-6 text-center text-sm text-muted">{t("jobsEmpty")}</p>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {jobs.map((job) => (
        <Card key={job.id}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-base font-bold tracking-wide text-foreground">
                {job.code}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {formatDateTime(job.createdAt)}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              <Badge tone={PRINT_STATUS_TONE[job.status]}>
                {t(PRINT_STATUS_KEY[job.status])}
              </Badge>
              <Badge tone={job.paymentStatus === "paid" ? "success" : "warning"}>
                {job.paymentStatus === "paid"
                  ? t("paymentStatusPaid")
                  : t("paymentStatusUnpaid")}
              </Badge>
            </div>
          </div>

          <p className="mt-2 text-sm text-foreground">
            {t("jobSpecs", {
              copies: job.copies,
              color: job.colorMode === "color" ? t("color") : t("bw"),
              paper: job.paperSize,
              sided: job.sided === "double" ? t("double") : t("single"),
            })}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-muted">
              {t("pagesLabel")}:{" "}
              <span className="font-medium text-foreground">{job.pageCount}</span>
            </span>
            <span className="text-muted">
              {t("priceLabel")}:{" "}
              <span className="font-semibold text-foreground">
                {satangToBaht(job.priceSatang)} {t("priceUnitBaht")}
              </span>
            </span>
            {job.paymentMethod && (
              <span className="text-xs text-muted">
                {job.paymentMethod === "cash"
                  ? t("paymentCashShort")
                  : job.paymentMethod === "promptpay_qr"
                    ? t("paymentPromptPayShort")
                    : t("paymentTabShort")}
              </span>
            )}
          </div>

          {job.paymentStatus === "unpaid" && (
            <div className="mt-2 rounded-xl bg-warning-surface px-3 py-2 text-xs text-warning">
              {job.paymentMethod === "promptpay_qr"
                ? t("paymentPromptPayHint")
                : t("paymentCashHint")}
            </div>
          )}

          {job.paymentStatus === "unpaid" &&
            job.paymentMethod === "promptpay_qr" &&
            job.priceSatang > 0 &&
            slug && (
              <div className="mt-2">
                {qrByJob[job.id] ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-muted-surface/60 p-3 text-center">
                    <p className="text-xs font-medium text-foreground">
                      {t("paymentQrTitle")}
                    </p>
                    {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR generated per request */}
                    <img
                      src={qrByJob[job.id]}
                      alt={t("paymentQrTitle")}
                      className="size-40 rounded-lg bg-white p-2"
                    />
                    <p className="text-xs text-muted">
                      {t("paymentQrHint", {
                        price: satangToBaht(job.priceSatang),
                      })}
                    </p>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={loadingId === job.id}
                    onClick={() => loadQr(job.id)}
                  >
                    <QrCode className="size-4" />
                    {t("showPaymentQr")}
                  </Button>
                )}
              </div>
            )}

          <div className="mt-2 rounded-xl bg-muted-surface/60 p-3">
            <p className="mb-1.5 text-xs font-medium text-muted">
              {t("filesLabel")} ({job.files.length})
            </p>
            <ul className="flex flex-col gap-1.5">
              {job.files.map((f) => (
                <li
                  key={f.id}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                    <FileText className="size-4 shrink-0 text-muted" />
                    <span className="truncate">{f.fileName}</span>
                  </span>
                  <a
                    href={`/api/print-files/${f.id}?download=1`}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-brand-700 hover:underline"
                  >
                    <Download className="size-3.5" />
                    {t("download")}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {showCustomer && (
            <p className="mt-2 text-xs text-muted">
              {t("customerLabel")}: {job.customerName}
              {job.customerPhone ? ` · ${job.customerPhone}` : ""}
            </p>
          )}

          {job.note && <p className="mt-2 text-sm text-muted">{job.note}</p>}
        </Card>
      ))}
    </div>
  );
}
