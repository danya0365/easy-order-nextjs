"use client";

import { useTranslations } from "next-intl";
import { Plus, Trash2 } from "lucide-react";

import { bahtToSatang, satangToBaht } from "@/src/presentation/lib/money";
import { Button } from "@/src/presentation/components/ui/Button";
import { Input } from "@/src/presentation/components/ui/Input";

export type SplitTenderMethod = "cash" | "promptpay_qr" | "transfer";

export interface SplitTenderRow {
  method: SplitTenderMethod;
  /** Baht string as typed by the cashier. */
  amount: string;
  reference: string;
}

export function emptySplitRows(hasPromptpay: boolean): SplitTenderRow[] {
  return [
    { method: "cash", amount: "", reference: "" },
    {
      method: hasPromptpay ? "promptpay_qr" : "transfer",
      amount: "",
      reference: "",
    },
  ];
}

/** Convert editor rows to integer-satang tenders (blank rows skipped). */
export function splitRowsToTenders(rows: SplitTenderRow[]) {
  return rows
    .map((r) => ({
      method: r.method,
      amountSatang: bahtToSatang(Number(r.amount)),
      reference: r.reference.trim() || null,
    }))
    .filter((r) => Number.isFinite(r.amountSatang) && r.amountSatang > 0);
}

export function splitRowsTotalSatang(rows: SplitTenderRow[]): number {
  return rows.reduce((sum, r) => {
    const n = Number(r.amount);
    if (!Number.isFinite(n) || n <= 0) return sum;
    return sum + bahtToSatang(n);
  }, 0);
}

/**
 * Split-tender rows (cash / PromptPay / transfer) with live remaining balance.
 * Shared by the unified POS checkout and the order-detail "collect payment".
 */
export function SplitTenderEditor({
  rows,
  onChange,
  totalSatang,
  hasPromptpay,
}: {
  rows: SplitTenderRow[];
  onChange: (rows: SplitTenderRow[]) => void;
  totalSatang: number;
  hasPromptpay: boolean;
}) {
  const t = useTranslations("pos");
  const paid = splitRowsTotalSatang(rows);
  const diff = totalSatang - paid;

  function update(idx: number, patch: Partial<SplitTenderRow>) {
    onChange(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-border bg-muted-surface/40 p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              {t("splitRow", { n: idx + 1 })}
            </span>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                className="inline-flex items-center gap-1 text-xs text-error hover:underline"
              >
                <Trash2 className="size-3.5" />
                {t("splitRemove")}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={row.method}
              onChange={(e) =>
                update(idx, { method: e.target.value as SplitTenderMethod })
              }
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            >
              <option value="cash">{t("splitMethodCash")}</option>
              {hasPromptpay && (
                <option value="promptpay_qr">{t("splitMethodPromptpay")}</option>
              )}
              <option value="transfer">{t("splitMethodTransfer")}</option>
            </select>
            <Input
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder={t("splitAmount")}
              value={row.amount}
              onChange={(e) => update(idx, { amount: e.target.value })}
            />
          </div>
          <Input
            className="mt-2"
            maxLength={80}
            placeholder={t("splitReference")}
            value={row.reference}
            onChange={(e) => update(idx, { reference: e.target.value })}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= 6}
          onClick={() =>
            onChange([
              ...rows,
              {
                method: hasPromptpay ? "promptpay_qr" : "transfer",
                amount: "",
                reference: "",
              },
            ])
          }
        >
          <Plus className="size-4" />
          {t("splitAdd")}
        </Button>
        <span
          className={
            diff === 0
              ? "text-sm font-medium text-success"
              : diff > 0
                ? "text-sm font-medium text-warning"
                : "text-sm font-medium text-error"
          }
        >
          {diff === 0
            ? t("splitExact")
            : diff > 0
              ? t("splitRemaining", { amount: satangToBaht(diff) })
              : t("splitOver", { amount: satangToBaht(-diff) })}
        </span>
      </div>
    </div>
  );
}
