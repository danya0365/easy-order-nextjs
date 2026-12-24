"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Wallet } from "lucide-react";

import type { CreditBill, CustomerCreditAccount } from "@/src/domain/entities";
import { settleTabPaymentAction } from "@/src/presentation/actions/credit-tab-actions";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { formatDate } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";

/**
 * Counter-staff credit collection card, shown on a tab bill's order detail
 * (StaffCreditCollectCard) and on the staff customer detail for operators with
 * the `credit_collect` permission. Payments still settle oldest bills first via
 * SettleTabPaymentUseCase; the server action is the source of truth for limits.
 */
export function StaffCreditCollectCard({
  customerId,
  customerName,
  outstandingSatang,
  accountStatus,
  bills,
  highlightOrderId,
}: {
  customerId: string;
  customerName?: string | null;
  outstandingSatang: number;
  accountStatus: CustomerCreditAccount["status"];
  bills: CreditBill[];
  highlightOrderId?: string;
}) {
  const t = useTranslations("tabs");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();

  const outstandingBaht = (outstandingSatang / 100).toFixed(2);

  function submit(formData: FormData) {
    start(async () => {
      const res = await settleTabPaymentAction(formData);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("settledToast"));
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Wallet className="size-5" />
            {t("staffCollectTitle")}
          </span>
        }
        subtitle={t("settleDesc")}
        action={
          <Badge tone={accountStatus === "active" ? "success" : "warning"}>
            {accountStatus === "active"
              ? t("statusActive")
              : accountStatus === "suspended"
                ? t("statusSuspended")
                : t("statusClosed")}
          </Badge>
        }
      />
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-muted-surface px-3 py-2">
        <span className="text-sm font-medium text-foreground">
          {customerName || "—"}
        </span>
        <span className="text-sm text-muted">
          {t("outstanding")}:{" "}
          <strong className="text-base font-bold text-error">
            ฿{satangToBaht(outstandingSatang)}
          </strong>
        </span>
      </div>

      <div className="mb-4 flex flex-col gap-2">
        <p className="text-sm font-medium text-foreground">{t("billsTitle")}</p>
        {bills.length === 0 ? (
          <p className="text-sm text-muted">{t("billsEmpty")}</p>
        ) : (
          <ul className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {bills.map((b) => (
              <li
                key={b.orderId}
                className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                    {t("billNo", { no: b.orderNo })}
                    {b.orderId === highlightOrderId && (
                      <Badge tone="brand">{t("staffCollectThisBill")}</Badge>
                    )}
                    {b.overdue && <Badge tone="danger">{t("overdueBadge")}</Badge>}
                  </p>
                  <p className="text-xs text-muted">
                    {t("billDue")}:{" "}
                    {b.dueAt ? formatDate(b.dueAt) : t("noDue")}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs text-muted">{t("billOutstanding")}</p>
                  <p className="font-semibold text-foreground">
                    ฿{satangToBaht(b.outstandingSatang)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <form
        key={outstandingSatang}
        action={submit}
        className="flex flex-col gap-3"
      >
        <input type="hidden" name="customerId" value={customerId} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField
            label={t("settleAmount")}
            htmlFor={`staff-credit-amount-${customerId}`}
          >
            <Input
              id={`staff-credit-amount-${customerId}`}
              name="amountBaht"
              type="number"
              min="0.01"
              max={outstandingBaht}
              step="0.01"
              inputMode="decimal"
              defaultValue={outstandingBaht}
              required
            />
          </FormField>
          <FormField
            label={t("settleMethod")}
            htmlFor={`staff-credit-method-${customerId}`}
          >
            <select
              id={`staff-credit-method-${customerId}`}
              name="method"
              defaultValue="cash"
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            >
              <option value="cash">{t("methodCash")}</option>
              <option value="promptpay_qr">{t("methodPromptpay")}</option>
              <option value="transfer">{t("methodTransfer")}</option>
            </select>
          </FormField>
        </div>
        <FormField
          label={t("settleNote")}
          htmlFor={`staff-credit-note-${customerId}`}
        >
          <Input
            id={`staff-credit-note-${customerId}`}
            name="note"
            maxLength={200}
          />
        </FormField>
        <Button type="submit" loading={pending} disabled={pending}>
          {pending ? t("settling") : t("settleSubmit")}
        </Button>
      </form>
    </Card>
  );
}
