import Link from "next/link";
import { AlertTriangle, Download, Phone, MessageSquare } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import { Card } from "@/src/presentation/components/ui/Card";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate } from "@/src/presentation/lib/format-date";
import { hasCreditIdCard, type AgingBucket } from "@/src/domain/services/credit-tab";

const AGING_KEY = {
  current: "aging0",
  "1-7": "aging1",
  "8-30": "aging2",
  "30+": "aging3",
} as const satisfies Record<AgingBucket, string>;

/** Owner debtor list: every customer with a credit line and/or outstanding tab. */
export async function TabsListView({ shopId }: { shopId: string }) {
  const t = await getTranslations("tabs");
  const [shop, debtors, aging] = await Promise.all([
    container.shopRepository.findById(shopId),
    container.customerCreditRepository.listDebtors(shopId),
    container.customerCreditRepository.agingSummary(shopId),
  ]);

  const withDebt = debtors.filter((d) => d.account.outstandingSatang > 0);
  const totalOutstanding = withDebt.reduce(
    (sum, d) => sum + d.account.outstandingSatang,
    0,
  );
  const overdueCount = withDebt.filter((d) => d.overdue).length;

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-24">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-foreground">{t("title")}</h1>
          <p className="mt-0.5 text-sm text-muted">{t("subtitle")}</p>
        </div>
        <a
          href="/api/shop/tabs/export"
          className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted-surface"
        >
          <Download className="size-3.5" />
          {t("exportCsv")}
        </a>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label={t("statOutstanding")} value={`฿${satangToBaht(totalOutstanding)}`} />
        <Stat label={t("statDebtors")} value={`${withDebt.length}`} />
        <Stat
          label={t("statOverdue")}
          value={`${overdueCount}`}
          tone={overdueCount > 0 ? "danger" : undefined}
        />
      </div>

      {aging.totalBills > 0 && (
        <Card>
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-foreground">
              {t("agingTitle")}
            </p>
            <p className="text-xs text-muted">
              {t("agingBills", { count: aging.totalBills })}
            </p>
          </div>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {aging.buckets.map((b) => (
              <li
                key={b.bucket}
                className="flex items-center justify-between py-2 text-sm"
              >
                <span
                  className={
                    b.bucket === "current"
                      ? "text-muted"
                      : b.bucket === "1-7"
                        ? "text-foreground"
                        : "text-error"
                  }
                >
                  {t(AGING_KEY[b.bucket])}
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-muted">
                    {t("agingBills", { count: b.billCount })}
                  </span>
                  <span className="font-semibold text-foreground">
                    ฿{satangToBaht(b.outstandingSatang)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        {debtors.length === 0 ? (
          <div className="flex flex-col gap-2 py-4 text-center">
            <p className="font-medium text-foreground">{t("emptyTitle")}</p>
            <p className="text-sm text-muted">{t("emptyDesc")}</p>
            <Link href="/shop/customers" className="text-sm text-brand-600 underline">
              {t("backCustomer")}
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {debtors.map((d) => {
              const smsBody =
                d.account.outstandingSatang > 0
                  ? t("smsBodyNoDue", {
                      shop: shop?.name ?? "",
                      amount: satangToBaht(d.account.outstandingSatang),
                    })
                  : "";
              return (
                <li key={d.customer.id} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/shop/tabs/${d.customer.id}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {d.customer.displayName ?? d.customer.phone}
                    </Link>
                    <p className="text-xs text-muted">
                      {d.customer.phone} · {d.billCount} {t("billsTitle")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-foreground">
                      ฿{satangToBaht(d.account.outstandingSatang)}
                    </p>
                    <p className="text-xs text-muted">
                      {d.oldestDueAt ? formatDate(d.oldestDueAt) : t("noDue")}
                    </p>
                  </div>
                  {d.overdue && (
                    <Badge tone="danger">
                      <AlertTriangle className="size-3" />
                      {t("overdueBadge")}
                    </Badge>
                  )}
                  <Badge
                    tone={d.account.status === "active" ? "success" : "warning"}
                  >
                    {d.account.status === "active"
                      ? t("statusActive")
                      : d.account.status === "suspended"
                        ? t("statusSuspended")
                        : t("statusClosed")}
                  </Badge>
                  {d.account.status !== "closed" &&
                    !hasCreditIdCard(d.account) && (
                      <Badge tone="danger">{t("idCardMissingBadge")}</Badge>
                    )}
                  <div className="flex items-center gap-1">
                    <a
                      href={`tel:${d.customer.phone}`}
                      className="inline-flex size-8 items-center justify-center rounded-full border border-border text-muted hover:bg-muted-surface"
                      aria-label={t("callCustomer")}
                    >
                      <Phone className="size-4" />
                    </a>
                    {smsBody && (
                      <a
                        href={`sms:${d.customer.phone}?&body=${encodeURIComponent(smsBody)}`}
                        className="inline-flex size-8 items-center justify-center rounded-full border border-border text-muted hover:bg-muted-surface"
                        aria-label={t("smsCustomer")}
                      >
                        <MessageSquare className="size-4" />
                      </a>
                    )}
                  </div>
                  <Link
                    href={`/shop/tabs/${d.customer.id}`}
                    className="text-sm text-brand-600 underline"
                  >
                    {t("viewDetail")}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </main>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "danger";
}) {
  return (
    <div className="rounded-xl bg-muted-surface px-3 py-2">
      <p className="text-xs text-muted">{label}</p>
      <p
        className={
          tone === "danger"
            ? "text-lg font-bold text-error"
            : "text-lg font-bold text-foreground"
        }
      >
        {value}
      </p>
    </div>
  );
}
