import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { StatementPrintButton } from "@/src/presentation/components/tabs/StatementPrintButton";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate, formatDateTime } from "@/src/presentation/lib/format-date";

export const dynamic = "force-dynamic";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const AGING_KEY = {
  current: "aging0",
  "1-7": "aging1",
  "8-30": "aging2",
  "30+": "aging3",
} as const;

/** Printable customer statement (browser print → PDF). */
export default async function ShopTabStatementPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const [{ customerId }, { shopId }] = await Promise.all([
    params,
    requireShopAccess(),
  ]);
  if (!ID_RE.test(customerId)) notFound();

  const t = await getTranslations("tabs");
  const customer = await container.customerRepository.findById(
    shopId,
    customerId,
  );
  if (!customer) notFound();

  const credit = container.customerCreditRepository;
  const [shop, account, bills, payments] = await Promise.all([
    container.shopRepository.findById(shopId),
    credit.findAccount(shopId, customerId),
    credit.listOpenBills(shopId, customerId),
    credit.listPayments(shopId, customerId, 100),
  ]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 p-4 pb-24 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          href={`/shop/tabs/${customerId}`}
          className="inline-flex items-center gap-1 text-sm text-brand-600 underline"
        >
          <ArrowLeft className="size-4" />
          {t("backTabs")}
        </Link>
        <StatementPrintButton />
      </div>

      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
        <div>
          <p className="text-lg font-bold text-foreground">
            {shop?.name ?? ""}
          </p>
          <h1 className="mt-1 text-xl font-bold text-foreground">
            {t("statementTitle")}
          </h1>
        </div>
        <p className="text-xs text-muted">
          {t("statementIssueDate")} {formatDate(new Date().toISOString())}
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <p className="text-xs text-muted">{t("statementCustomer")}</p>
          <p className="font-medium text-foreground">
            {customer.displayName ?? customer.phone}
          </p>
          <p className="text-xs text-muted">{customer.phone}</p>
        </div>
        <div>
          <p className="text-xs text-muted">{t("outstanding")}</p>
          <p className="font-semibold text-foreground">
            ฿{satangToBaht(account?.outstandingSatang ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">{t("creditLimit")}</p>
          <p className="font-medium text-foreground">
            ฿{satangToBaht(account?.creditLimitSatang ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted">{t("dueDays")}</p>
          <p className="font-medium text-foreground">
            {account?.dueDays ?? "-"}
          </p>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold text-foreground">
          {t("statementOpenBills")}
        </h2>
        {bills.length === 0 ? (
          <p className="text-sm text-muted">{t("statementNoBills")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="py-1.5 pr-2">{t("statementBillNo")}</th>
                  <th className="py-1.5 pr-2">{t("billDate")}</th>
                  <th className="py-1.5 pr-2">{t("billDue")}</th>
                  <th className="py-1.5 pr-2 text-right">{t("billTotal")}</th>
                  <th className="py-1.5 pr-2 text-right">{t("billPaid")}</th>
                  <th className="py-1.5 pr-2 text-right">{t("billOutstanding")}</th>
                  <th className="py-1.5">{t("aging")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bills.map((b) => (
                  <tr key={b.orderId}>
                    <td className="py-1.5 pr-2">#{b.orderNo}</td>
                    <td className="py-1.5 pr-2">{formatDate(b.createdAt)}</td>
                    <td className="py-1.5 pr-2">
                      {b.dueAt ? formatDate(b.dueAt) : "-"}
                    </td>
                    <td className="py-1.5 pr-2 text-right">
                      ฿{satangToBaht(b.totalSatang)}
                    </td>
                    <td className="py-1.5 pr-2 text-right">
                      ฿{satangToBaht(b.paidSatang)}
                    </td>
                    <td className="py-1.5 pr-2 text-right font-medium">
                      ฿{satangToBaht(b.outstandingSatang)}
                    </td>
                    <td
                      className={
                        b.overdue ? "py-1.5 text-error" : "py-1.5 text-muted"
                      }
                    >
                      {t(AGING_KEY[b.aging])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold text-foreground">
          {t("statementPayments")}
        </h2>
        {payments.length === 0 ? (
          <p className="text-sm text-muted">{t("statementNoPayments")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="py-1.5 pr-2">{t("billDate")}</th>
                  <th className="py-1.5 pr-2">
                    {t("statementReceiptNo")}
                  </th>
                  <th className="py-1.5 pr-2">{t("settleMethod")}</th>
                  <th className="py-1.5 text-right">{t("settleAmount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((p) => (
                  <tr key={p.id} className={p.voidedAt ? "text-muted line-through" : ""}>
                    <td className="py-1.5 pr-2">{formatDateTime(p.createdAt)}</td>
                    <td className="py-1.5 pr-2">{p.receiptNo ?? "-"}</td>
                    <td className="py-1.5 pr-2">
                      {p.method === "cash"
                        ? t("methodCash")
                        : p.method === "promptpay_qr"
                          ? t("methodPromptpay")
                          : t("methodTransfer")}
                      {p.voidedAt ? ` (${t("paymentVoidedLabel")})` : ""}
                    </td>
                    <td className="py-1.5 text-right">
                      ฿{satangToBaht(p.amountSatang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="border-t border-border pt-3 text-xs text-muted">
        {t("statementFooter")}
      </p>
    </main>
  );
}
