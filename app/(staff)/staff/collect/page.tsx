import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowLeft, Wallet } from "lucide-react";

import { LookupCreditByQrUseCase } from "@/src/application/use-cases/credit-tab/LookupCreditByQrUseCase";
import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { StaffCreditCollectCard } from "@/src/presentation/components/pos/StaffCreditCollectCard";
import { StaffCreditQrScanner } from "@/src/presentation/components/pos/StaffCreditQrScanner";
import { Card } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

export const dynamic = "force-dynamic";

/**
 * Counter QR collection: staff with `credit_collect` scan a customer's member
 * QR (or paste its code) and settle open tab bills via the shared credit card.
 * Shop-scoped lookup; the scan itself never authorizes a write.
 */
export default async function StaffCollectPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const { shopId } = await requireStaffPagePermission("credit_collect");
  const { code } = await searchParams;
  const t = await getTranslations("tabs");
  const scanned = typeof code === "string" ? code.trim() : "";

  const lookup = scanned
    ? await new LookupCreditByQrUseCase(
        container.customerRepository,
        container.customerCreditRepository,
      ).execute(shopId, scanned)
    : null;
  const hasOutstanding =
    !!lookup?.account && lookup.account.outstandingSatang > 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-foreground">
            <Wallet className="size-5" />
            {t("staffCollectPageTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {t("staffCollectPageSubtitle")}
          </p>
        </div>
        <Link
          href="/staff/orders"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("staffCollectBackOrders")}
        </Link>
      </div>

      <StaffCreditQrScanner />

      {scanned && !lookup && (
        <Card>
          <EmptyState
            icon={<Wallet />}
            title={t("staffCollectQrNotFoundTitle")}
            description={t("staffCollectQrNotFoundDesc")}
          />
        </Card>
      )}

      {lookup && !hasOutstanding && (
        <Card>
          <EmptyState
            icon={<Wallet />}
            title={t("staffCollectNoOutstandingTitle")}
            description={t("staffCollectNoOutstandingDesc", {
              name: lookup.customer.displayName || lookup.customer.publicCode,
            })}
          />
        </Card>
      )}

      {lookup && hasOutstanding && lookup.account && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted">
              {t("staffCollectScannedLabel")}:{" "}
              <strong className="text-foreground">
                {lookup.customer.displayName || lookup.customer.publicCode}
              </strong>
            </span>
            <Link
              href={`/staff/customers/${lookup.customer.id}`}
              className="font-medium text-brand-600 hover:underline"
            >
              {t("staffCollectViewProfile")}
            </Link>
          </div>
          <StaffCreditCollectCard
            customerId={lookup.customer.id}
            customerName={lookup.customer.displayName}
            outstandingSatang={lookup.account.outstandingSatang}
            accountStatus={lookup.account.status}
            bills={lookup.bills}
          />
        </>
      )}
    </div>
  );
}
