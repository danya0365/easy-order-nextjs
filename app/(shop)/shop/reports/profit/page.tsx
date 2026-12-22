import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BarChart3, TrendingUp } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { GetProfitReportUseCase } from "@/src/application/use-cases/reports/GetProfitReportUseCase";
import { GetInventoryValuationUseCase } from "@/src/application/use-cases/reports/GetInventoryValuationUseCase";
import { PrintButton } from "@/src/presentation/components/ui/PrintButton";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { satangToBaht } from "@/src/presentation/lib/money";
import { profitMarginPercent } from "@/src/domain/services/profit";
import type { OrderLineKind } from "@/src/domain/entities";

export const dynamic = "force-dynamic";

const LINE_KIND_KEY = {
  menu: "lineKindMenu",
  product: "lineKindProduct",
  print: "lineKindPrint",
  rental: "lineKindRental",
} as const satisfies Record<OrderLineKind, string>;

function baht(satang: number): string {
  return `฿${satangToBaht(satang)}`;
}

export default async function ShopProfitReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { from, to } = await searchParams;
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("profit");

  const [report, valuation] = await Promise.all([
    new GetProfitReportUseCase(
      container.orderRepository,
      container.orderPaymentRepository,
      container.productRepository,
      container.menuItemRepository,
    ).execute({ shopId, from: from ?? null, to: to ?? null }),
    new GetInventoryValuationUseCase(container.productRepository).execute(
      shopId,
    ),
  ]);
  const margin = profitMarginPercent(
    report.grossProfitSatang,
    report.netSalesSatang,
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("pageTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("pageSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <form method="get" className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-xs text-muted">
              {t("fromLabel")}
              <input
                type="date"
                name="from"
                defaultValue={report.fromDate}
                aria-label={t("fromLabel")}
                className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <label className="flex items-center gap-1 text-xs text-muted">
              {t("toLabel")}
              <input
                type="date"
                name="to"
                defaultValue={report.toDate}
                aria-label={t("toLabel")}
                className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <button
              type="submit"
              className="rounded-full bg-brand-500 px-4 py-2 text-sm font-medium text-on-brand transition hover:bg-brand-600"
            >
              {t("viewAction")}
            </button>
          </form>
          <PrintButton label={t("printAction")} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href="/shop/reports/daily"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 font-medium text-foreground transition hover:bg-muted-surface"
        >
          <BarChart3 className="size-4" />
          {t("dailyReportLink")}
        </Link>
        <span className="text-muted">
          {t("periodLabel")}: {report.fromDate} – {report.toDate}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t("orders")} value={String(report.orderCount)} />
        <Stat label={t("netSales")} value={baht(report.netSalesSatang)} />
        <Stat label={t("cogs")} value={baht(report.cogsSatang)} />
        <Stat
          label={t("grossProfit")}
          value={baht(report.grossProfitSatang)}
        />
        <Stat
          label={t("margin")}
          value={margin === null ? "—" : `${margin}%`}
        />
        <Stat label={t("discount")} value={baht(report.discountSatang)} />
        <Stat label={t("refunds")} value={baht(report.refundsSatang)} />
        <Stat
          label={t("missingCost")}
          value={t("missingCostQty", {
            count: report.missingCostQuantity,
          })}
        />
      </div>

      <p className="text-xs text-muted">{t("costNote")}</p>

      <Card>
        <CardHeader title={t("byLineKindTitle")} />
        {report.byLineKind.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.byLineKind.map((row) => (
              <li
                key={row.lineKind}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {t(LINE_KIND_KEY[row.lineKind])}
                  {row.missingCostQuantity > 0 && (
                    <span className="ml-1.5 text-xs text-warning">
                      ({t("missingCostQty", { count: row.missingCostQuantity })})
                    </span>
                  )}
                </span>
                <span className="text-muted">
                  {t("qty")} {row.quantity} · {t("revenue")}{" "}
                  <span className="font-medium text-foreground">
                    {baht(row.revenueSatang)}
                  </span>{" "}
                  · {t("cogs")} {baht(row.cogsSatang)} · {t("profit")}{" "}
                  <span className="font-medium text-foreground">
                    {baht(row.profitSatang)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("byItemTitle")} />
        {report.byItem.length === 0 ? (
          <p className="text-sm text-muted">{t("noData")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-3 font-medium">{t("colKind")}</th>
                  <th className="py-2 pr-3 font-medium">{t("colItem")}</th>
                  <th className="py-2 pr-3 text-right font-medium">
                    {t("colQty")}
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">
                    {t("colRevenue")}
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">
                    {t("colCogs")}
                  </th>
                  <th className="py-2 text-right font-medium">
                    {t("colProfit")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.byItem.map((row) => (
                  <tr key={`${row.lineKind}:${row.itemId ?? row.name}`}>
                    <td className="py-2 pr-3 text-xs text-muted">
                      {t(LINE_KIND_KEY[row.lineKind])}
                    </td>
                    <td className="py-2 pr-3 text-foreground">
                      {row.name}
                      {row.missingCost && (
                        <span className="ml-1.5">
                          <Badge tone="warning">{t("missingCostBadge")}</Badge>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right text-muted">
                      {row.quantity}
                    </td>
                    <td className="py-2 pr-3 text-right text-foreground">
                      {baht(row.revenueSatang)}
                    </td>
                    <td className="py-2 pr-3 text-right text-muted">
                      {baht(row.cogsSatang)}
                    </td>
                    <td className="py-2 text-right font-medium text-foreground">
                      {baht(row.profitSatang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              <TrendingUp className="size-5" />
              {t("inventoryTitle")}
            </span>
          }
          subtitle={t("inventorySubtitle")}
        />
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat
            label={t("inventoryValue")}
            value={baht(valuation.totalValueSatang)}
          />
          <Stat
            label={t("inventoryUnits")}
            value={String(valuation.totalUnits)}
          />
          <Stat
            label={t("inventoryTracked")}
            value={String(valuation.trackedCount)}
          />
          <Stat
            label={t("inventoryMissingCost")}
            value={String(valuation.missingCostCount)}
          />
        </div>
        {valuation.rows.length === 0 ? (
          <p className="text-sm text-muted">{t("inventoryEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr className="border-b border-border">
                  <th className="py-2 pr-3 font-medium">{t("colProduct")}</th>
                  <th className="py-2 pr-3 text-right font-medium">
                    {t("colStock")}
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">
                    {t("colUnitCost")}
                  </th>
                  <th className="py-2 text-right font-medium">
                    {t("colValue")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {valuation.rows.map((row) => (
                  <tr key={row.productId}>
                    <td className="py-2 pr-3 text-foreground">
                      {row.name}
                      {row.sku ? (
                        <span className="ml-1.5 text-xs text-muted">
                          ({row.sku})
                        </span>
                      ) : null}
                      {row.isLowStock && (
                        <span className="ml-1.5">
                          <Badge tone="warning">{t("lowStockBadge")}</Badge>
                        </span>
                      )}
                      {row.missingCost && (
                        <span className="ml-1.5">
                          <Badge tone="warning">{t("missingCostBadge")}</Badge>
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right text-muted">
                      {row.stockQty} {row.unit}
                    </td>
                    <td className="py-2 pr-3 text-right text-muted">
                      {row.costSatang === null
                        ? "—"
                        : baht(row.costSatang)}
                    </td>
                    <td className="py-2 text-right font-medium text-foreground">
                      {baht(row.valueSatang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-center">
      <p className="text-base font-bold text-foreground">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}
