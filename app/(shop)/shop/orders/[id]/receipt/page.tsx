import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { formatOrderLineOptions } from "@/src/domain/services/menu-options";
import { PrintButton } from "@/src/presentation/components/ui/PrintButton";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import type {
  OrderLineKind,
  OrderPaymentMethod,
  OrderPaymentTenderMethod,
} from "@/src/domain/entities";

export const dynamic = "force-dynamic";

const LINE_KIND_KEY = {
  menu: "receiptLineKindMenu",
  product: "receiptLineKindProduct",
  print: "receiptLineKindPrint",
  rental: "receiptLineKindRental",
} as const satisfies Record<OrderLineKind, string>;

const TENDER_KEY = {
  cash: "splitMethodCash",
  promptpay_qr: "splitMethodPromptpay",
  tab: "payTab",
  transfer: "splitMethodTransfer",
} as const satisfies Record<OrderPaymentTenderMethod, string>;

const METHOD_KEY = {
  cash: "payCash",
  promptpay_qr: "payPromptpay",
  tab: "payTab",
  mixed: "paymentMethodMixed",
  transfer: "splitMethodTransfer",
} as const satisfies Record<OrderPaymentMethod, string>;

/** Printable customer receipt: items, totals, tenders and refunds. */
export default async function ShopOrderReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { shopId } = await requireShopAccess();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const t = await getTranslations("pos");

  const [found, shop, payments, refunds] = await Promise.all([
    container.orderRepository.findById(shopId, id),
    container.shopRepository.findById(shopId),
    container.orderPaymentRepository.listPaymentsByOrder(shopId, id),
    container.orderPaymentRepository.listRefundsByOrder(shopId, id),
  ]);
  if (!found) notFound();

  const order = found;
  const refundedTotal = refunds.reduce((s, r) => s + r.amountSatang, 0);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <Link
          href={`/shop/orders/${order.id}`}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t("receiptBack")}
        </Link>
        <PrintButton label={t("receiptPrint")} />
      </div>

      <article className="rounded-2xl border border-border bg-card p-6 text-sm text-foreground print:rounded-none print:border-0 print:p-0">
        <header className="border-b border-border pb-4 text-center">
          <h1 className="text-lg font-bold">{shop?.name ?? ""}</h1>
          <p className="mt-1 text-base font-semibold">
            {t("receiptTitle")}
          </p>
          <p className="mt-1 text-xs text-muted">
            {t("receiptOrderNo", { no: order.orderNo })} ·{" "}
            {order.paymentStatus === "paid"
              ? t("receiptPaid")
              : t("receiptUnpaid")}
          </p>
          <p className="text-xs text-muted">
            {t("receiptDate")}: {formatDateTime(order.createdAt)}
          </p>
        </header>

        <ul className="flex flex-col gap-1 border-b border-border py-3">
          {order.items.map((it) => (
            <li key={it.id} className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block">
                  {it.nameSnapshot} ×{it.quantity}
                </span>
                <span className="block text-xs text-muted">
                  {t(LINE_KIND_KEY[it.lineKind])} · ฿
                  {satangToBaht(it.unitPriceSatang)}
                </span>
                {it.options?.length > 0 && (
                  <span className="block text-xs text-muted">
                    {formatOrderLineOptions(it.options)}
                  </span>
                )}
              </span>
              <span className="shrink-0">
                ฿{satangToBaht(it.lineTotalSatang)}
              </span>
            </li>
          ))}
        </ul>

        <dl className="flex flex-col gap-1 border-b border-border py-3">
          <div className="flex justify-between">
            <dt className="text-muted">{t("receiptSubtotal")}</dt>
            <dd>฿{satangToBaht(order.subtotalSatang)}</dd>
          </div>
          {order.discountSatang > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted">{t("receiptDiscount")}</dt>
              <dd>−฿{satangToBaht(order.discountSatang)}</dd>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <dt>{t("receiptTotal")}</dt>
            <dd>฿{satangToBaht(order.totalSatang)}</dd>
          </div>
        </dl>

        {payments.length > 0 && (
          <section className="border-b border-border py-3">
            <h2 className="mb-1.5 text-xs font-semibold text-muted">
              {t("receiptPayments")}
            </h2>
            <ul className="flex flex-col gap-1">
              {payments.map((p) => (
                <li
                  key={p.id}
                  className={
                    p.voidedAt ? "flex justify-between text-muted line-through" : "flex justify-between"
                  }
                >
                  <span>
                    {t(TENDER_KEY[p.method])}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.voidedAt ? ` · ${t("receiptVoided")}` : ""}
                  </span>
                  <span>฿{satangToBaht(p.amountSatang)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {refunds.length > 0 && (
          <section className="border-b border-border py-3">
            <h2 className="mb-1.5 text-xs font-semibold text-muted">
              {t("receiptRefunds")} · ฿{satangToBaht(refundedTotal)}
            </h2>
            <ul className="flex flex-col gap-1">
              {refunds.map((r) => (
                <li key={r.id} className="flex justify-between">
                  <span>
                    {t(TENDER_KEY[r.method])} · {r.reason}
                  </span>
                  <span>−฿{satangToBaht(r.amountSatang)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <dl className="flex flex-col gap-1 py-3 text-xs text-muted">
          <div className="flex justify-between">
            <dt>{t("receiptPaymentMethod")}</dt>
            <dd>{t(METHOD_KEY[order.paymentMethod])}</dd>
          </div>
          {order.shiftId && (
            <div className="flex justify-between">
              <dt>{t("receiptShift")}</dt>
              <dd>{order.shiftId.slice(0, 8)}</dd>
            </div>
          )}
          {(order.customerName || order.customerPhone) && (
            <div className="flex justify-between gap-3">
              <dt>{t("receiptCustomer")}</dt>
              <dd className="text-right">
                {[order.customerName, order.customerPhone]
                  .filter(Boolean)
                  .join(" · ")}
              </dd>
            </div>
          )}
          {order.note && (
            <div className="flex justify-between gap-3">
              <dt>{t("receiptNote")}</dt>
              <dd className="text-right">{order.note}</dd>
            </div>
          )}
        </dl>

        <p className="border-t border-border pt-3 text-center text-xs text-muted">
          {t("receiptThankYou")}
        </p>
      </article>
    </div>
  );
}
