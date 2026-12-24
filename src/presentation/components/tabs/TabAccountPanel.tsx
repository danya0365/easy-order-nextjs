"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Phone, MessageSquare, Ban, RotateCcw } from "lucide-react";

import type {
  CreditBill,
  CreditLedgerEntry,
  CustomerCreditAccount,
  TabPayment,
} from "@/src/domain/entities";
import {
  setCreditAccountStatusAction,
  settleTabPaymentAction,
  updateCreditAccountAction,
  voidTabPaymentAction,
  writeOffTabBillAction,
} from "@/src/presentation/actions/credit-tab-actions";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { useConfirm } from "@/src/presentation/components/ui/ConfirmDialog";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate } from "@/src/presentation/lib/format-date";
import { CreditIdCardPanel } from "./CreditIdCardPanel";
import { OpenTabAccountForm } from "./OpenTabAccountForm";
import { TabReminderBox } from "./TabReminderBox";

const AGING_KEY = {
  current: "aging0",
  "1-7": "aging1",
  "8-30": "aging2",
  "30+": "aging3",
} as const satisfies Record<CreditBill["aging"], string>;

const LEDGER_KEY = {
  charge: "ledgerCharge",
  payment: "ledgerPayment",
  adjust: "ledgerAdjust",
  writeoff: "ledgerWriteoff",
} as const satisfies Record<CreditLedgerEntry["kind"], string>;

export function TabAccountPanel({
  shopName,
  customer,
  account,
  bills,
  ledger,
  payments,
}: {
  shopName: string;
  customer: { id: string; displayName: string | null; phone: string };
  account: CustomerCreditAccount | null;
  bills: CreditBill[];
  ledger: CreditLedgerEntry[];
  payments: TabPayment[];
}) {
  const t = useTranslations("tabs");
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const [pending, start] = useTransition();

  const outstandingSatang = account?.outstandingSatang ?? 0;
  const availableSatang = account
    ? Math.max(0, account.creditLimitSatang - account.outstandingSatang)
    : 0;
  const outstandingBaht = satangToBaht(outstandingSatang);
  const oldestDue = bills.find((b) => b.overdue)?.dueAt ?? null;

  const smsBody = oldestDue
    ? t("smsBody", { shop: shopName, amount: outstandingBaht, date: formatDate(oldestDue) })
    : t("smsBodyNoDue", { shop: shopName, amount: outstandingBaht });

  function refresh(msg: string) {
    toast.success(msg);
    router.refresh();
  }

  function saveAccount(formData: FormData) {
    start(async () => {
      const res = await updateCreditAccountAction(formData);
      if (res.error) toast.error(res.error);
      else refresh(t("accountSaved"));
    });
  }

  function settle(formData: FormData) {
    start(async () => {
      const res = await settleTabPaymentAction(formData);
      if (res.error) toast.error(res.error);
      else refresh(t("settledToast"));
    });
  }

  async function suspend() {
    if (
      !(await confirm({
        title: t("suspendConfirmTitle"),
        message: t("suspendConfirmDesc"),
        confirmLabel: t("suspend"),
        tone: "danger",
      }))
    )
      return;
    start(async () => {
      const res = await setCreditAccountStatusAction(customer.id, "suspend");
      if (res.error) toast.error(res.error);
      else refresh(t("suspendedToast"));
    });
  }

  function resume() {
    start(async () => {
      const res = await setCreditAccountStatusAction(customer.id, "resume");
      if (res.error) toast.error(res.error);
      else refresh(t("resumedToast"));
    });
  }

  async function writeOff(orderId: string) {
    if (
      !(await confirm({
        title: t("writeOffConfirmTitle"),
        message: t("writeOffConfirmDesc"),
        confirmLabel: t("writeOff"),
        tone: "danger",
      }))
    )
      return;
    start(async () => {
      const res = await writeOffTabBillAction(customer.id, orderId);
      if (res.error) toast.error(res.error);
      else refresh(t("writeOffDone"));
    });
  }

  async function voidPayment(paymentId: string) {
    if (
      !(await confirm({
        title: t("paymentVoidConfirmTitle"),
        message: t("paymentVoidConfirmDesc"),
        confirmLabel: t("paymentVoid"),
        tone: "danger",
      }))
    )
      return;
    start(async () => {
      const res = await voidTabPaymentAction(customer.id, paymentId);
      if (res.error) toast.error(res.error);
      else refresh(t("paymentVoided"));
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Summary + reminder */}
      {account && (
        <Card>
          <CardHeader title={t("accountTitle")} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Summary label={t("outstanding")} value={`฿${outstandingBaht}`} tone="danger" />
            <Summary label={t("creditLimit")} value={`฿${satangToBaht(account.creditLimitSatang)}`} />
            <Summary label={t("available")} value={`฿${satangToBaht(availableSatang)}`} />
            <Summary label={t("dueDays")} value={`${account.dueDays}`} />
          </div>
          {account.autoIncreaseEnabled && (
            <p className="mt-2 text-xs text-muted">
              {t("autoIncreaseStreak", {
                count: account.onTimeStreak,
                target: 3,
              })}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge tone={account.status === "active" ? "success" : "warning"}>
              {account.status === "active"
                ? t("statusActive")
                : account.status === "suspended"
                  ? t("statusSuspended")
                  : t("statusClosed")}
            </Badge>
            <a
              href={`tel:${customer.phone}`}
              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
            >
              <Phone className="size-4" />
              {t("callCustomer")}
            </a>
            <a
              href={`sms:${customer.phone}?&body=${encodeURIComponent(smsBody)}`}
              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted-surface"
            >
              <MessageSquare className="size-4" />
              {t("smsCustomer")}
            </a>
            {account.status === "active" ? (
              <Button variant="ghost" size="sm" onClick={suspend} disabled={pending}>
                <Ban className="size-4" />
                {t("suspend")}
              </Button>
            ) : account.status === "suspended" ? (
              <Button variant="outline" size="sm" onClick={resume} disabled={pending}>
                <RotateCcw className="size-4" />
                {t("resume")}
              </Button>
            ) : null}
          </div>
        </Card>
      )}

      {account && (
        <CreditIdCardPanel customerId={customer.id} account={account} />
      )}

      {account && (
        <TabReminderBox
          shopName={shopName}
          phone={customer.phone}
          outstandingSatang={outstandingSatang}
          oldestOverdueDueAt={oldestDue}
          nextDueAt={bills.find((b) => !b.overdue && b.dueAt)?.dueAt ?? null}
        />
      )}

      {!account ? (
        <Card>
          <CardHeader title={t("openTitle")} subtitle={t("openDesc")} />
          <OpenTabAccountForm customerId={customer.id} />
        </Card>
      ) : (
        <>
          {/* Money received */}
          <Card>
            <CardHeader title={t("settle")} subtitle={t("settleDesc")} />
            <form
              key={account.outstandingSatang}
              action={settle}
              className="flex flex-col gap-3"
            >
              <input type="hidden" name="customerId" value={customer.id} />
              <div className="grid grid-cols-2 gap-3">
                <FormField label={t("settleAmount")} htmlFor="tab-amount">
                  <Input
                    id="tab-amount"
                    name="amountBaht"
                    type="number"
                    min="0.01"
                    max={(outstandingSatang / 100).toFixed(2)}
                    step="0.01"
                    inputMode="decimal"
                    defaultValue={(outstandingSatang / 100).toFixed(2)}
                    required
                  />
                </FormField>
                <FormField label={t("settleMethod")} htmlFor="tab-method">
                  <select
                    id="tab-method"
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
              <FormField label={t("settleNote")} htmlFor="tab-settle-note">
                <Input id="tab-settle-note" name="note" maxLength={200} />
              </FormField>
              <Button type="submit" loading={pending} disabled={pending || outstandingSatang <= 0}>
                {pending ? t("settling") : t("settleSubmit")}
              </Button>
            </form>
          </Card>

          {/* Account settings */}
          <Card>
            <CardHeader title={t("accountTitle")} />
            <form action={saveAccount} className="flex flex-col gap-3">
              <input type="hidden" name="customerId" value={customer.id} />
              <div className="grid grid-cols-2 gap-3">
                <FormField label={t("creditLimit")} htmlFor="tab-edit-limit">
                  <Input
                    id="tab-edit-limit"
                    name="limitBaht"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    defaultValue={satangToBaht(account.creditLimitSatang)}
                    required
                  />
                </FormField>
                <FormField label={t("dueDays")} htmlFor="tab-edit-due">
                  <Input
                    id="tab-edit-due"
                    name="dueDays"
                    type="number"
                    min="0"
                    max="90"
                    step="1"
                    defaultValue={account.dueDays}
                    required
                  />
                </FormField>
              </div>
              <FormField label={t("accountNote")} htmlFor="tab-edit-note">
                <Input id="tab-edit-note" name="note" maxLength={200} defaultValue={account.note ?? ""} />
              </FormField>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  name="autoIncreaseEnabled"
                  value="1"
                  defaultChecked={account.autoIncreaseEnabled}
                  className="mt-0.5 size-4 accent-brand-500"
                />
                <input type="hidden" name="autoIncreaseEnabled" value="0" />
                <span>
                  <span className="font-medium">{t("autoIncreaseLabel")}</span>
                  <span className="block text-xs text-muted">
                    {t("autoIncreaseHint")}
                  </span>
                </span>
              </label>
              <Button type="submit" variant="outline" loading={pending} disabled={pending}>
                {pending ? t("saving") : t("saveAccount")}
              </Button>
            </form>
          </Card>

          {/* Bills */}
          <Card>
            <CardHeader title={t("billsTitle")} />
            {bills.length === 0 ? (
              <p className="text-sm text-muted">{t("billsEmpty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {bills.map((b) => (
                  <li key={b.orderId} className="flex flex-wrap items-center gap-2 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">
                        {t("billNo", { no: b.orderNo })}
                      </p>
                      <p className="text-xs text-muted">
                        {t("billDue")}: {b.dueAt ? formatDate(b.dueAt) : t("noDue")} ·{" "}
                        {t(AGING_KEY[b.aging])}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-muted">
                        {t("billTotal")} ฿{satangToBaht(b.totalSatang)}
                      </p>
                      <p className="font-semibold text-foreground">
                        {t("billOutstanding")} ฿{satangToBaht(b.outstandingSatang)}
                      </p>
                    </div>
                    {b.overdue && <Badge tone="danger">{t("overdueBadge")}</Badge>}
                    {b.outstandingSatang > 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => writeOff(b.orderId)}
                        disabled={pending}
                      >
                        {t("writeOff")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Ledger */}
          <Card>
            <CardHeader title={t("ledgerTitle")} />
            {ledger.length === 0 ? (
              <p className="text-sm text-muted">{t("ledgerEmpty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {ledger.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {t(LEDGER_KEY[e.kind])}
                      </p>
                      <p className="text-xs text-muted">{formatDate(e.createdAt)}</p>
                    </div>
                    <div className="text-right">
                      <p
                        className={
                          e.amountSatang < 0 ? "text-success" : "text-foreground"
                        }
                      >
                        {e.amountSatang < 0 ? "-" : "+"}฿
                        {satangToBaht(Math.abs(e.amountSatang))}
                      </p>
                      <p className="text-xs text-muted">
                        {t("ledgerBalance")} ฿{satangToBaht(e.balanceAfterSatang)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Payments */}
          <Card>
            <CardHeader title={t("paymentsTitle")} />
            {payments.length === 0 ? (
              <p className="text-sm text-muted">{t("paymentsEmpty")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        ฿{satangToBaht(p.amountSatang)}
                        {p.receiptNo ? ` · ${p.receiptNo}` : ""}
                      </p>
                      <p className="text-xs text-muted">
                        {formatDate(p.createdAt)}
                        {p.voidedAt ? ` · ${t("paymentVoidedLabel")}` : ""}
                      </p>
                    </div>
                    {!p.voidedAt && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => voidPayment(p.id)}
                        disabled={pending}
                      >
                        {t("paymentVoid")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function Summary({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "danger";
}) {
  return (
    <div className="rounded-lg bg-muted-surface px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p
        className={
          tone === "danger"
            ? "font-semibold text-error"
            : "font-semibold text-foreground"
        }
      >
        {value}
      </p>
    </div>
  );
}
