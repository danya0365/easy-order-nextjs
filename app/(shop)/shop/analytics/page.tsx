import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import {
  GetShopAnalyticsUseCase,
  ANALYTICS_RANGES,
  normalizeRange,
} from "@/src/application/use-cases/analytics/GetShopAnalyticsUseCase";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { DailyTrendChart } from "@/src/presentation/components/analytics/DailyTrendChart";
import { BreakdownList } from "@/src/presentation/components/analytics/BreakdownList";
import { satangToBaht } from "@/src/presentation/lib/money";
import { cn } from "@/src/presentation/components/ui/cn";
import type {
  OrderLineKind,
  OrderSaleType,
  OrderStatus,
} from "@/src/domain/entities";
import type { AgingBucket } from "@/src/domain/services/credit-tab";

const AGING_KEY = {
  current: "aging0",
  "1-7": "aging1",
  "8-30": "aging2",
  "30+": "aging3",
} as const satisfies Record<AgingBucket, string>;

export const dynamic = "force-dynamic";

const STATUS_KEY = {
  pending: "statusPending",
  preparing: "statusPreparing",
  ready: "statusReady",
  completed: "statusCompleted",
  cancelled: "statusCancelled",
} as const;

const SALE_TYPE_KEY = {
  food: "saleTypeFood",
  retail: "saleTypeRetail",
  print: "saleTypePrint",
  rental: "saleTypeRental",
  mixed: "saleTypeMixed",
} as const satisfies Record<OrderSaleType, string>;

const LINE_KIND_KEY = {
  menu: "lineKindMenu",
  product: "lineKindProduct",
  print: "lineKindPrint",
  rental: "lineKindRental",
} as const satisfies Record<OrderLineKind, string>;

export default async function ShopAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const { days } = await searchParams;
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("analytics");
  const tOrder = await getTranslations("order");
  const tTabs = await getTranslations("tabs");

  const range = normalizeRange(days);
  const [data, aging] = await Promise.all([
    new GetShopAnalyticsUseCase(container.analyticsRepository).execute(
      shopId,
      range,
    ),
    container.customerCreditRepository.agingSummary(shopId),
  ]);

  const statusRows = data.byStatus.map((r) => ({
    ...r,
    name: tOrder(STATUS_KEY[r.key as OrderStatus]),
  }));
  const saleTypeRows = data.bySaleType.map((r) => ({
    ...r,
    name: t(SALE_TYPE_KEY[r.key as OrderSaleType]),
  }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        {ANALYTICS_RANGES.map((d) => (
          <Link
            key={d}
            href={`/shop/analytics?days=${d}`}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-medium transition",
              d === range
                ? "bg-brand-500 text-on-brand"
                : "bg-muted-surface text-muted hover:text-foreground",
            )}
          >
            {t("rangeDays", { days: d })}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label={t("summaryOrders")} value={String(data.summary.orders)} />
        <Stat
          label={t("summaryRevenue")}
          value={`฿${satangToBaht(data.summary.revenueSatang)}`}
        />
        <Stat
          label={t("summaryCustomers")}
          value={String(data.summary.customers)}
        />
      </div>

      <Card>
        <CardHeader title={t("trendTitle")} />
        {data.summary.orders === 0 ? (
          <EmptyState title={t("noData")} />
        ) : (
          <DailyTrendChart data={data.daily} />
        )}
      </Card>

      <Card>
        <CardHeader title={t("byStatusTitle")} />
        {statusRows.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <BreakdownList rows={statusRows} />
        )}
      </Card>

      <Card>
        <CardHeader title={t("bySaleTypeTitle")} />
        {saleTypeRows.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <BreakdownList rows={saleTypeRows} />
        )}
      </Card>

      <Card>
        <CardHeader title={t("byLineKindTitle")} />
        {data.byLineKind.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {data.byLineKind.map((r) => (
              <li
                key={r.key}
                className="flex items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {t(LINE_KIND_KEY[r.key])}
                </span>
                <span className="text-muted">
                  {t("lineKindRow", {
                    qty: r.quantity,
                    revenue: satangToBaht(r.revenueSatang),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("topCustomersTitle")} />
        {data.topCustomers.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <BreakdownList rows={data.topCustomers} />
        )}
      </Card>

      <Card>
        <CardHeader
          title={t("tabOutstandingTitle")}
          action={
            <Link
              href="/shop/tabs"
              className="text-sm text-brand-600 underline"
            >
              {t("tabViewAll")}
            </Link>
          }
        />
        {aging.totalBills === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Stat
                label={t("tabOutstanding")}
                value={`฿${satangToBaht(aging.totalOutstandingSatang)}`}
              />
              <Stat
                label={t("tabOverdue")}
                value={`฿${satangToBaht(aging.overdueOutstandingSatang)}`}
              />
            </div>
            <ul className="flex flex-col divide-y divide-border">
              {aging.buckets.map((b) => (
                <li
                  key={b.bucket}
                  className="flex items-center justify-between py-1.5 text-sm"
                >
                  <span className="text-muted">
                    {tTabs(AGING_KEY[b.bucket])}
                  </span>
                  <span className="font-medium text-foreground">
                    ฿{satangToBaht(b.outstandingSatang)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3 text-center">
      <p className="text-xl font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}
