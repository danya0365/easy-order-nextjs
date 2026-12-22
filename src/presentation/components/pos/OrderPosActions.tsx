"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RotateCcw, Wallet } from "lucide-react";

import {
  recordPosPaymentAction,
  refundOrderAction,
  splitPosPaymentAction,
} from "@/src/presentation/actions/pos-actions";
import type {
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
} from "@/src/domain/entities";
import { bahtToSatang, satangToBaht } from "@/src/presentation/lib/money";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { Textarea } from "@/src/presentation/components/ui/Textarea";
import { useToast } from "@/src/presentation/components/ui/Toast";
import {
  SplitTenderEditor,
  emptySplitRows,
  splitRowsToTenders,
  splitRowsTotalSatang,
  type SplitTenderRow,
} from "./SplitTenderEditor";

function makeKey(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Order-detail POS controls: collect payment (single or split tenders) for an
 * unpaid bill, and append refunds for a paid bill. Mutations go through the
 * audited/rate-limited server actions; refresh re-reads the order.
 */
export function OrderPosActions({
  orderId,
  totalSatang,
  paidSatang,
  refundedSatang,
  paymentMethod,
  paymentStatus,
  status,
  hasPromptpay,
  canCollect: canCollectAllowed = true,
  canRefund: canRefundAllowed = true,
}: {
  orderId: string;
  totalSatang: number;
  paidSatang: number;
  refundedSatang: number;
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  status: OrderStatus;
  hasPromptpay: boolean;
  /** Permission gate (defaults true for owners/admins). */
  canCollect?: boolean;
  canRefund?: boolean;
}) {
  const t = useTranslations("pos");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();

  const [showSplit, setShowSplit] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitTenderRow[]>(() =>
    emptySplitRows(hasPromptpay),
  );
  const collectKeyRef = useRef<string>("");

  const [refundBaht, setRefundBaht] = useState(
    Math.max(0, totalSatang - refundedSatang) / 100 > 0
      ? ((totalSatang - refundedSatang) / 100).toFixed(2)
      : "",
  );
  const [refundReason, setRefundReason] = useState("");
  const [refundMethod, setRefundMethod] = useState<
    "cash" | "promptpay_qr" | "transfer"
  >("cash");

  const remaining = Math.max(0, totalSatang - paidSatang);
  const refundable = Math.max(0, totalSatang - refundedSatang);
  const canCollect =
    canCollectAllowed &&
    paymentStatus === "unpaid" &&
    status !== "cancelled" &&
    paymentMethod !== "tab" &&
    remaining > 0;
  const canRefund =
    canRefundAllowed &&
    paymentStatus === "paid" &&
    refundable > 0 &&
    refundedSatang >= 0;

  function collect(method: "cash" | "promptpay_qr", amountSatang: number) {
    start(async () => {
      if (!collectKeyRef.current) collectKeyRef.current = makeKey();
      const res = await recordPosPaymentAction({
        orderId,
        method,
        amountSatang,
        idempotencyKey: collectKeyRef.current,
      });
      if (res.ok) {
        collectKeyRef.current = "";
        toast.success(t("collectDone"));
        router.refresh();
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  function submitSplit() {
    const tenders = splitRowsToTenders(splitRows);
    if (
      tenders.length === 0 ||
      splitRowsTotalSatang(splitRows) !== remaining
    ) {
      toast.error(t("errors.payment_mismatch"));
      return;
    }
    start(async () => {
      const res = await splitPosPaymentAction({
        orderId,
        payments: tenders,
        idempotencyKeyPrefix: makeKey(),
      });
      if (res.ok) {
        setShowSplit(false);
        setSplitRows(emptySplitRows(hasPromptpay));
        toast.success(t("collectDone"));
        router.refresh();
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  function submitRefund() {
    const amountSatang = bahtToSatang(Number(refundBaht));
    if (!Number.isFinite(amountSatang) || amountSatang <= 0) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    if (refundReason.trim().length < 2) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    start(async () => {
      const res = await refundOrderAction({
        orderId,
        amountSatang,
        reason: refundReason.trim(),
        method: refundMethod,
      });
      if (res.ok) {
        setRefundReason("");
        toast.success(t("refundDone"));
        router.refresh();
      } else {
        toast.error(res.error || t("errors.invalid_input"));
      }
    });
  }

  if (!canCollect && !canRefund) return null;

  return (
    <div className="flex flex-col gap-4 print:hidden">
      {canCollect && (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Wallet className="size-5" />
                {t("collectTitle")}
              </span>
            }
            subtitle={t("collectRemaining", {
              amount: satangToBaht(remaining),
            })}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending}
              onClick={() => collect("cash", remaining)}
            >
              {t("collectCashFull")}
            </Button>
            {hasPromptpay && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => collect("promptpay_qr", remaining)}
              >
                {t("collectPromptpayFull")}
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setShowSplit((v) => !v)}
            >
              {t("collectSplit")}
            </Button>
          </div>
          {showSplit && (
            <div className="mt-4">
              <SplitTenderEditor
                rows={splitRows}
                onChange={setSplitRows}
                totalSatang={remaining}
                hasPromptpay={hasPromptpay}
              />
              <Button
                className="mt-3"
                disabled={pending}
                loading={pending}
                onClick={submitSplit}
              >
                {t("checkout", { amount: satangToBaht(remaining) })}
              </Button>
            </div>
          )}
        </Card>
      )}

      {canRefund && (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <RotateCcw className="size-5" />
                {t("refundTitle")}
              </span>
            }
            subtitle={
              refundedSatang > 0
                ? `${t("refundedSoFar", { amount: satangToBaht(refundedSatang) })} · ${t("refundRemaining", { amount: satangToBaht(refundable) })}`
                : t("refundRemaining", { amount: satangToBaht(refundable) })
            }
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">
                {t("refundAmount")}
              </span>
              <Input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={refundBaht}
                onChange={(e) => setRefundBaht(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">
                {t("refundMethod")}
              </span>
              <select
                value={refundMethod}
                onChange={(e) =>
                  setRefundMethod(
                    e.target.value as "cash" | "promptpay_qr" | "transfer",
                  )
                }
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              >
                <option value="cash">{t("splitMethodCash")}</option>
                {hasPromptpay && (
                  <option value="promptpay_qr">
                    {t("splitMethodPromptpay")}
                  </option>
                )}
                <option value="transfer">{t("splitMethodTransfer")}</option>
              </select>
            </label>
          </div>
          <div className="mt-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-foreground">
                {t("refundReason")}
              </span>
              <Textarea
                rows={2}
                maxLength={300}
                placeholder={t("refundReasonPlaceholder")}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </label>
          </div>
          <Button
            className="mt-3"
            variant="danger"
            disabled={pending}
            loading={pending}
            onClick={submitRefund}
          >
            {t("refundAction")}
          </Button>
        </Card>
      )}
    </div>
  );
}
