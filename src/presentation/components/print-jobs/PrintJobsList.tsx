"use client";

import { useTranslations } from "next-intl";
import { Download, FileText } from "lucide-react";

import type { PrintJobStatus, PrintJobWithFiles } from "@/src/domain/entities";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card } from "@/src/presentation/components/ui/Card";
import { formatDateTime } from "@/src/presentation/lib/format-date";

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
}: {
  jobs: PrintJobWithFiles[];
  showCustomer?: boolean;
}) {
  const t = useTranslations("print");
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
            <Badge tone={PRINT_STATUS_TONE[job.status]}>
              {t(PRINT_STATUS_KEY[job.status])}
            </Badge>
          </div>

          <p className="mt-2 text-sm text-foreground">
            {t("jobSpecs", {
              copies: job.copies,
              color: job.colorMode === "color" ? t("color") : t("bw"),
              paper: job.paperSize,
              sided: job.sided === "double" ? t("double") : t("single"),
            })}
          </p>

          <div className="mt-2 rounded-xl bg-muted-surface/60 p-3">
            <p className="mb-1.5 text-xs font-medium text-muted">
              {t("filesLabel")} ({job.files.length})
            </p>
            <ul className="flex flex-col gap-1.5">
              {job.files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 text-sm">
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

          {job.note && (
            <p className="mt-2 text-sm text-muted">{job.note}</p>
          )}
        </Card>
      ))}
    </div>
  );
}
