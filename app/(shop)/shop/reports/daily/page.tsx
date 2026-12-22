import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TrendingUp } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { GetDailyReportUseCase } from "@/src/application/use-cases/shift/GetDailyReportUseCase";
import { PrintButton } from "@/src/presentation/components/ui/PrintButton";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import type {
  OrderLineKind,
  OrderPaymentTenderMethod,
  OrderSaleType,
} from "@/src/domain/entities";

export const dynamic = "force-dynamic";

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

const METHOD_KEY = {
  cash: "methodCash",
  promptpay_qr: "methodPromptpay",
  tab: "methodTab",
  transfer: "methodTransfer",
} as const satisfies Record<OrderPaymentTenderMethod, string>;

export default async function ShopDailyReportPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const { date } = await searchParams;
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("shift");

  const report = await new GetDailyReportUseCase(
    container.orderRepository,
    container.orderPaymentRepository,
    container.posShiftRepository,
  ).execute({ shopId, date: date ?? null });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("reportTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("reportSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <form method="get" className="flex items-center gap-2">
            <input
              type="date"
              name="date"
              defaultValue={report.date}
              aria-label={t("reportDate")}
              className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            />
            <button
              type="submit"
              className="rounded-full bg-brand-500 px-4 py-2 text-sm font-medium text-on-brand transition hover:bg-brand-600"
            >
              {t("reportView")}
            </button>
          </form>
          <PrintButton label={t("printReport")} />
          <Link
            href="/shop/reports/profit"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <TrendingUp className="size-4" />
            {t("profitReportLink")}
          </Link>
        </div>
      </div>

      <p className="text-sm font-medium text-foreground">
        {t("reportDate")}: {report.date}
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t("reportOrders")} value={String(report.orderCount)} />
        <Stat label={t("reportPaid")} value={String(report.paidOrders)} />
        <Stat label={t("reportUnpaid")} value={String(report.unpaidOrders)} />
        <Stat
          label={t("reportGross")}
          value={`฿${satangToBaht(report.grossSalesSatang)}`}
        />
        <Stat
          label={t("reportDiscount")}
          value={`฿${satangToBaht(report.discountSatang)}`}
        />
        <Stat
          label={t("reportRefunds")}
          value={`฿${satangToBaht(report.refundsSatang)}`}
        />
        <Stat
          label={t("reportNet")}
          value={`฿${satangToBaht(report.netSalesSatang)}`}
        />
        <Stat
          label={t("reportNetCash")}
          value={`฿${satangToBaht(report.netCashSatang)}`}
        />
        <Stat
          label={t("reportCashIn")}
          value={`฿${satangToBaht(report.cashInSatang)}`}
        />
        <Stat
          label={t("reportCashRefund")}
          value={`฿${satangToBaht(report.cashRefundSatang)}`}
        />
      </div>

      <Card>
        <CardHeader title={t("reportBySaleType")} />
        {report.bySaleType.length === 0 ? (
          <p className="text-sm text-muted">{t("reportNoData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.bySaleType.map((row) => (
              <li
                key={row.saleType}
                className="flex items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {t(SALE_TYPE_KEY[row.saleType])}
                </span>
                <span className="text-muted">
                  {t("reportBills", { count: row.orders })} ·{" "}
                  <span className="font-medium text-foreground">
                    ฿{satangToBaht(row.revenueSatang)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("reportByLineKind")} />
        {report.byLineKind.length === 0 ? (
          <p className="text-sm text-muted">{t("reportNoData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.byLineKind.map((row) => (
              <li
                key={row.lineKind}
                className="flex items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {t(LINE_KIND_KEY[row.lineKind])}
                </span>
                <span className="text-muted">
                  {t("reportQty")} {row.quantity} ·{" "}
                  <span className="font-medium text-foreground">
                    ฿{satangToBaht(row.revenueSatang)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("reportByPayment")} />
        {report.byPaymentMethod.length === 0 ? (
          <p className="text-sm text-muted">{t("reportNoData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.byPaymentMethod.map((row) => (
              <li
                key={row.method}
                className="flex items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {t(METHOD_KEY[row.method])}
                </span>
                <span className="text-muted">
                  {row.count} ·{" "}
                  <span className="font-medium text-foreground">
                    ฿{satangToBaht(row.amountSatang)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("reportRefundsList")} />
        {report.refunds.length === 0 ? (
          <p className="text-sm text-muted">{t("reportNoData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.refunds.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="min-w-0">
                  <Link
                    href={`/shop/orders/${r.orderId}`}
                    className="text-brand-600 underline"
                  >
                    {r.reason}
                  </Link>
                  <span className="block text-xs text-muted">
                    {formatTime(r.createdAt)} ·{" "}
                    {t(METHOD_KEY[r.method] ?? "methodCash")}
                  </span>
                </span>
                <span className="font-medium text-error">
                  −฿{satangToBaht(r.amountSatang)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title={t("reportShifts")} />
        {report.shifts.length === 0 ? (
          <p className="text-sm text-muted">{t("reportNoData")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {report.shifts.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-foreground">
                  {formatDateTime(s.openedAt)}
                  {s.closedAt ? ` → ${formatTime(s.closedAt)}` : ""}
                </span>
                <span className="text-xs text-muted">
                  {t("openingFloatLabel")} ฿{satangToBaht(s.openingFloatSatang)}
                  {s.varianceSatang !== null
                    ? ` · ${t("variance")} ฿${satangToBaht(s.varianceSatang)}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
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
