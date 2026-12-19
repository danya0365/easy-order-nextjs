import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { container } from "@/src/infrastructure/di/container";
import { TabAccountPanel } from "@/src/presentation/components/tabs/TabAccountPanel";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** One customer's full credit account: bills, ledger, payments and actions. */
export async function TabDetailView({
  shopId,
  customerId,
}: {
  shopId: string;
  customerId: string;
}) {
  const t = await getTranslations("tabs");
  if (!ID_RE.test(customerId)) notFound();
  const customer = await container.customerRepository.findById(shopId, customerId);
  if (!customer) notFound();

  const credit = container.customerCreditRepository;
  const [shop, account, bills, ledger, payments] = await Promise.all([
    container.shopRepository.findById(shopId),
    credit.findAccount(shopId, customerId),
    credit.listOpenBills(shopId, customerId),
    credit.listLedger(shopId, customerId, 50),
    credit.listPayments(shopId, customerId, 50),
  ]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-24">
      <div className="flex flex-col gap-1">
        <Link
          href="/shop/tabs"
          className="inline-flex items-center gap-1 text-sm text-brand-600 underline"
        >
          <ArrowLeft className="size-4" />
          {t("backTabs")}
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-foreground">
            {customer.displayName ?? customer.phone}
          </h1>
          {account && (
            <Link
              href={`/shop/tabs/${customerId}/statement`}
              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted-surface"
            >
              <Printer className="size-3.5" />
              {t("statementTitle")}
            </Link>
          )}
        </div>
        <p className="text-sm text-muted">
          {customer.phone}
          {account
            ? ` · ${t("balanceSummary", {
                outstanding: (account.outstandingSatang / 100).toFixed(2),
                limit: (account.creditLimitSatang / 100).toFixed(2),
              })}`
            : ""}
        </p>
      </div>

      <TabAccountPanel
        shopName={shop?.name ?? ""}
        customer={{
          id: customer.id,
          displayName: customer.displayName,
          phone: customer.phone,
        }}
        account={account}
        bills={bills}
        ledger={ledger}
        payments={payments}
      />
    </main>
  );
}
