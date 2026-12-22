"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Download, FileText } from "lucide-react";

import type {
  PrintJobStatus,
  PrintJobWithFiles,
  PrintPaymentMethod,
} from "@/src/domain/entities";
import {
  adjustPrintPageCountAction,
  markPrintJobPaidAction,
  updatePrintJobStatusAction,
} from "@/src/presentation/actions/print-actions";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { useConfirm } from "@/src/presentation/components/ui/ConfirmDialog";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";
import {
  PRINT_STATUS_KEY,
  PRINT_STATUS_TONE,
} from "@/src/presentation/components/print-jobs/PrintJobsList";

type NextAction = {
  status: PrintJobStatus;
  labelKey:
    | "actionPrinting"
    | "actionReady"
    | "actionCompleted"
    | "actionCancelled";
  variant: "primary" | "outline" | "danger";
};

const NEXT_ACTIONS: Record<PrintJobStatus, NextAction[]> = {
  received: [
    { status: "printing", labelKey: "actionPrinting", variant: "primary" },
    { status: "cancelled", labelKey: "actionCancelled", variant: "outline" },
  ],
  printing: [
    { status: "ready", labelKey: "actionReady", variant: "primary" },
    { status: "cancelled", labelKey: "actionCancelled", variant: "outline" },
  ],
  ready: [
    { status: "completed", labelKey: "actionCompleted", variant: "primary" },
    { status: "cancelled", labelKey: "actionCancelled", variant: "outline" },
  ],
  completed: [],
  cancelled: [],
};

const PAY_METHODS: {
  method: PrintPaymentMethod;
  labelKey: "markPaidCash" | "markPaidPromptPay" | "markPaidTab";
}[] = [
  { method: "cash", labelKey: "markPaidCash" },
  { method: "promptpay_qr", labelKey: "markPaidPromptPay" },
  { method: "tab", labelKey: "markPaidTab" },
];

export function ShopPrintQueue({ jobs }: { jobs: PrintJobWithFiles[] }) {
  const t = useTranslations("print");
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageInputs, setPageInputs] = useState<Record<string, string>>({});

  async function changeStatus(jobId: string, status: PrintJobStatus) {
    if (status === "cancelled") {
      const ok = await confirm({
        title: t("actionCancelConfirm"),
        tone: "danger",
        confirmLabel: t("actionCancelled"),
      });
      if (!ok) return;
    }
    setBusyId(jobId);
    try {
      const res = await updatePrintJobStatusAction(jobId, status);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("actionSaved"));
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function markPaid(jobId: string, method: PrintPaymentMethod) {
    setBusyId(jobId);
    try {
      const res = await markPrintJobPaidAction(jobId, method);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("paymentConfirmed"));
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function savePageCount(job: PrintJobWithFiles) {
    const raw = pageInputs[job.id] ?? String(job.pageCount || "");
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    setBusyId(job.id);
    try {
      const res = await adjustPrintPageCountAction(job.id, n);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("adjustPagesSaved"));
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  if (jobs.length === 0) {
    return (
      <Card>
        <p className="py-8 text-center text-sm text-muted">
          {t("shopQueueEmpty")}
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {jobs.map((job) => {
        const paid = job.paymentStatus === "paid";
        const actions = NEXT_ACTIONS[job.status].filter(
          (a) => !(a.status === "printing" && !paid),
        );
        const canAdjust = !paid && job.status === "received";
        const canPay = !paid && job.status !== "cancelled";
        const pageValue =
          pageInputs[job.id] ?? (job.pageCount > 0 ? String(job.pageCount) : "");
        return (
          <Card key={job.id} data-testid={`print-job-${job.code}`}>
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
                <Badge tone={paid ? "success" : "warning"}>
                  {paid
                    ? t("paymentStatusPaid")
                    : t("paymentStatusUnpaid")}
                </Badge>
              </div>
            </div>

            <p className="mt-2 text-sm text-foreground">
              {job.customerName}
              {job.customerPhone ? ` · ${job.customerPhone}` : ""}
            </p>
            <p className="mt-0.5 text-sm text-foreground">
              {t("jobSpecs", {
                copies: job.copies,
                color: job.colorMode === "color" ? t("color") : t("bw"),
                paper: job.paperSize,
                sided: job.sided === "double" ? t("double") : t("single"),
              })}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-muted">
                {t("pagesLabel")}:{" "}
                <span className="font-medium text-foreground">
                  {job.pageCount}
                </span>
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

            {!paid && (
              <p className="mt-2 rounded-xl bg-warning-surface px-3 py-2 text-xs text-warning">
                {t("unpaidNotice")}
              </p>
            )}

            {canAdjust && (
              <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-muted-surface/60 p-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                  {t("adjustPagesLabel")}
                  <Input
                    type="number"
                    min={1}
                    max={10000}
                    value={pageValue}
                    onChange={(e) =>
                      setPageInputs((prev) => ({
                        ...prev,
                        [job.id]: e.target.value,
                      }))
                    }
                    disabled={busyId !== null}
                    className="w-24"
                  />
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={busyId === job.id}
                  disabled={busyId !== null}
                  onClick={() => savePageCount(job)}
                >
                  {t("adjustPagesSave")}
                </Button>
              </div>
            )}

            {job.note && <p className="mt-1 text-sm text-muted">{job.note}</p>}

            <div className="mt-3 rounded-xl bg-muted-surface/60 p-3">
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

            {canPay && (
              <div className="mt-3 flex flex-wrap gap-2">
                {PAY_METHODS.filter(
                  (m) => m.method !== "tab" || job.customerId !== null,
                ).map((m) => (
                  <Button
                    key={m.method}
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={busyId === job.id}
                    disabled={busyId !== null}
                    onClick={() => markPaid(job.id, m.method)}
                  >
                    {t(m.labelKey)}
                  </Button>
                ))}
              </div>
            )}

            {actions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {actions.map((a) => (
                  <Button
                    key={a.status}
                    size="sm"
                    variant={a.variant}
                    loading={busyId === job.id}
                    disabled={busyId !== null}
                    onClick={() => changeStatus(job.id, a.status)}
                  >
                    {t(a.labelKey)}
                  </Button>
                ))}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
