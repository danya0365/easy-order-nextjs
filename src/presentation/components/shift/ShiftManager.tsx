"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Clock, LockKeyhole, Unlock } from "lucide-react";

import type { PosShift } from "@/src/domain/entities";
import {
  closeShiftAction,
  openShiftAction,
} from "@/src/presentation/actions/shift-actions";
import { bahtToSatang, satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useToast } from "@/src/presentation/components/ui/Toast";

export interface CurrentShiftSummary {
  shift: PosShift;
  cashInSatang: number;
  cashRefundSatang: number;
  expectedCashSatang: number;
}

function VarianceText({ value }: { value: number | null }) {
  const t = useTranslations("shift");
  if (value === null) return <span className="text-muted">—</span>;
  if (value === 0) {
    return <span className="font-medium text-success">{t("varianceZero")}</span>;
  }
  return (
    <span
      className={
        value > 0 ? "font-medium text-success" : "font-medium text-error"
      }
    >
      {value > 0 ? t("varianceOver") : t("varianceShort")} ฿
      {satangToBaht(Math.abs(value))}
    </span>
  );
}

/** Shift open/close + reconciliation history (owner/staff counter). */
export function ShiftManager({
  current,
  history,
  canManage = true,
}: {
  current: CurrentShiftSummary | null;
  history: PosShift[];
  /** When false (no `pos_shift`), hide open/close controls and show read-only notice. */
  canManage?: boolean;
}) {
  const t = useTranslations("shift");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();

  const [floatBaht, setFloatBaht] = useState("");
  const [openNote, setOpenNote] = useState("");
  const [countedBaht, setCountedBaht] = useState("");
  const [closeNote, setCloseNote] = useState("");

  function openShift() {
    const amount = bahtToSatang(Number(floatBaht || 0));
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    start(async () => {
      const res = await openShiftAction({
        openingFloatSatang: amount,
        note: openNote.trim() || null,
      });
      if (res.ok) {
        setFloatBaht("");
        setOpenNote("");
        toast.success(t("openToast"));
        router.refresh();
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  function closeShift() {
    const amount = bahtToSatang(Number(countedBaht));
    if (!Number.isFinite(amount) || amount < 0 || countedBaht.trim() === "") {
      toast.error(t("errors.invalid_input"));
      return;
    }
    start(async () => {
      const res = await closeShiftAction({
        countedCashSatang: amount,
        note: closeNote.trim() || null,
      });
      if (res.ok) {
        setCountedBaht("");
        setCloseNote("");
        toast.success(
          t("closeToast", {
            amount: satangToBaht(res.varianceSatang ?? 0),
          }),
        );
        router.refresh();
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {!canManage && (
        <div className="rounded-xl bg-muted-surface px-3 py-2 text-sm text-muted">
          {t("readOnlyNotice")}
        </div>
      )}
      {current ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Clock className="size-5" />
                {t("currentTitle")}
              </span>
            }
            subtitle={`${t("openedAt")}: ${formatDateTime(current.shift.openedAt)}`}
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat
              label={t("openingFloatLabel")}
              value={`฿${satangToBaht(current.shift.openingFloatSatang)}`}
            />
            <Stat
              label={t("cashIn")}
              value={`฿${satangToBaht(current.cashInSatang)}`}
            />
            <Stat
              label={t("cashRefund")}
              value={`฿${satangToBaht(current.cashRefundSatang)}`}
            />
            <Stat
              label={t("expectedCash")}
              value={`฿${satangToBaht(current.expectedCashSatang)}`}
            />
          </div>

          {canManage && (
          <div className="mt-4 border-t border-border pt-4">
            <h3 className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <LockKeyhole className="size-4" />
              {t("closeTitle")}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-foreground">
                  {t("countedCash")}
                </span>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={countedBaht}
                  onChange={(e) => setCountedBaht(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium text-foreground">
                  {t("closeNote")}
                </span>
                <Textarea
                  rows={1}
                  maxLength={200}
                  value={closeNote}
                  onChange={(e) => setCloseNote(e.target.value)}
                />
              </label>
            </div>
            <Button
              className="mt-3"
              variant="danger"
              disabled={pending}
              loading={pending}
              onClick={closeShift}
            >
              {t("closeAction")}
            </Button>
          </div>
          )}
        </Card>
      ) : canManage ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Unlock className="size-5" />
                {t("openTitle")}
              </span>
            }
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">
                {t("openingFloat")}
              </span>
              <Input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                value={floatBaht}
                onChange={(e) => setFloatBaht(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">
                {t("openNote")}
              </span>
              <Textarea
                rows={1}
                maxLength={200}
                value={openNote}
                onChange={(e) => setOpenNote(e.target.value)}
              />
            </label>
          </div>
          <Button
            className="mt-3"
            disabled={pending}
            loading={pending}
            onClick={openShift}
          >
            {t("openAction")}
          </Button>
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-muted">{t("noOpenShift")}</p>
        </Card>
      )}

      <Card>
        <CardHeader title={t("historyTitle")} />
        {history.length === 0 ? (
          <p className="text-sm text-muted">{t("historyEmpty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {history.map((s) => (
              <li key={s.id} className="flex flex-col gap-1 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {formatDateTime(s.openedAt)}
                    {s.closedAt ? ` → ${formatDateTime(s.closedAt)}` : ""}
                  </span>
                  <Badge tone={s.status === "open" ? "success" : "neutral"}>
                    {s.status === "open"
                      ? t("statusOpen")
                      : t("statusClosed")}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                  <span>
                    {t("openingFloatLabel")} ฿
                    {satangToBaht(s.openingFloatSatang)}
                  </span>
                  {s.expectedCashSatang !== null && (
                    <span>
                      {t("expectedCash")} ฿
                      {satangToBaht(s.expectedCashSatang)}
                    </span>
                  )}
                  {s.countedCashSatang !== null && (
                    <span>
                      {t("countedLabel")} ฿{satangToBaht(s.countedCashSatang)}
                    </span>
                  )}
                  {s.varianceSatang !== null && (
                    <span>
                      {t("variance")}: <VarianceText value={s.varianceSatang} />
                    </span>
                  )}
                </div>
                {s.note && (
                  <p className="text-xs text-muted">
                    {t("noteLabel")}: {s.note}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-center">
      <p className="text-lg font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}
