import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarChart3 } from "lucide-react";

import { container } from "@/src/infrastructure/di/container";
import { GetShiftOverviewUseCase } from "@/src/application/use-cases/shift/GetShiftOverviewUseCase";
import { ShiftManager } from "@/src/presentation/components/shift/ShiftManager";

/**
 * Shared shift screen, rendered under either the owner shell (`/shop/shifts`)
 * or the staff shell (`/staff/shifts`). Callers authorize the route first.
 */
export async function ShiftPageView({
  shopId,
  showDailyReport,
  canManage,
}: {
  shopId: string;
  showDailyReport: boolean;
  canManage: boolean;
}) {
  const t = await getTranslations("shift");
  const overview = await new GetShiftOverviewUseCase(
    container.posShiftRepository,
    container.orderPaymentRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("pageSubtitle")}</p>
        </div>
        {showDailyReport && (
          <Link
            href="/shop/reports/daily"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <BarChart3 className="size-4" />
            {t("dailyReportLink")}
          </Link>
        )}
      </div>
      <ShiftManager
        current={overview.current}
        history={overview.history}
        canManage={canManage}
      />
    </div>
  );
}
