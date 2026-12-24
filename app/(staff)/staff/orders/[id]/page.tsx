import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ReceiptText } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { hasStaffPermission } from "@/src/domain/types/permissions";
import { formatOrderLineOptions } from "@/src/domain/services/menu-options";
import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { OrderPosActions } from "@/src/presentation/components/pos/OrderPosActions";
import { StaffCreditCollectCard } from "@/src/presentation/components/pos/StaffCreditCollectCard";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime } from "@/src/presentation/lib/format-date";

export const dynamic = "force-dynamic";

type StatusKey =
  | "statusPending"
  | "statusPreparing"
  | "statusReady"
  | "statusCompleted"
  | "statusCancelled";

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Staff bill detail: summary + collect/refund controls gated by the operator's
 * `pos_sell` / `pos_refund` permissions (owner-only order actions stay hidden).
 */
export default async function StaffOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, shopId } = await requireStaffPagePermission(
    "pos_sell",
    "pos_refund",
    "pos_shift",
    "credit_collect",
  );
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const [tPos, tOrder] = await Promise.all([
    getTranslations("pos"),
    getTranslations("order"),
  ]);
  const [found, shop, paidSatang, refundedSatang] = await Promise.all([
    container.orderRepository.findById(shopId, id),
    container.shopRepository.findById(shopId),
    container.orderPaymentRepository.sumActivePaymentsByOrder(shopId, id),
    container.orderPaymentRepository.sumRefundsByOrder(shopId, id),
  ]);
  if (!found) notFound();
  const order = found;
  const canCollectCredit =
    hasStaffPermission(user, "credit_collect") &&
    order.paymentMethod === "tab" &&
    !!order.customerId;
  const creditData = canCollectCredit
    ? await Promise.all([
        container.customerRepository.findById(shopId, order.customerId!),
        container.customerCreditRepository.findAccount(shopId, order.customerId!),
        container.customerCreditRepository.listOpenBills(shopId, order.customerId!),
      ])
    : null;
  const creditCustomer = creditData?.[0] ?? null;
  const creditAccount = creditData?.[1] ?? null;
  const creditBills = creditData?.[2] ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/staff/orders"
        className="inline-flex w-fit items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {tPos("staffOrderBack")}
      </Link>

      <Card>
        <CardHeader
          title={tOrder("orderNo", { no: order.orderNo })}
          subtitle={formatDateTime(order.createdAt)}
          action={
            <div className="flex flex-col items-end gap-1">
              <Badge
                tone={order.paymentStatus === "paid" ? "success" : "warning"}
              >
                {order.paymentStatus === "paid"
                  ? tOrder("paid")
                  : tOrder("unpaid")}
              </Badge>
              <span className="text-xs text-muted">
                {tOrder(`status${cap(order.status)}` as StatusKey)}
              </span>
            </div>
          }
        />
        <ul className="flex flex-col gap-1.5 border-b border-border pb-3">
          {order.items.map((it) => (
            <li key={it.id} className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-sm text-foreground">
                  {it.nameSnapshot} ×{it.quantity}
                </span>
                {it.options && it.options.length > 0 && (
                  <span className="block text-xs text-muted">
                    {formatOrderLineOptions(it.options)}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-sm text-foreground">
                ฿{satangToBaht(it.lineTotalSatang)}
              </span>
            </li>
          ))}
        </ul>
        <dl className="flex flex-col gap-1 pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">{tPos("receiptSubtotal")}</dt>
            <dd className="text-foreground">
              ฿{satangToBaht(order.subtotalSatang)}
            </dd>
          </div>
          {order.discountSatang > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted">{tPos("receiptDiscount")}</dt>
              <dd className="text-foreground">
                −฿{satangToBaht(order.discountSatang)}
              </dd>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <dt className="text-foreground">{tPos("receiptTotal")}</dt>
            <dd className="text-foreground">
              ฿{satangToBaht(order.totalSatang)}
            </dd>
          </div>
        </dl>
        <Link
          href={`/staff/orders/${order.id}/receipt`}
          className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
        >
          <ReceiptText className="size-4" />
          {tPos("staffOrderOpenReceipt")}
        </Link>
      </Card>

      {creditAccount && creditAccount.outstandingSatang > 0 && (
        <StaffCreditCollectCard
          customerId={order.customerId!}
          customerName={creditCustomer?.displayName ?? order.customerName}
          outstandingSatang={creditAccount.outstandingSatang}
          accountStatus={creditAccount.status}
          bills={creditBills}
          highlightOrderId={order.id}
        />
      )}

      <OrderPosActions
        orderId={order.id}
        totalSatang={order.totalSatang}
        paidSatang={paidSatang}
        refundedSatang={refundedSatang}
        paymentMethod={order.paymentMethod}
        paymentStatus={order.paymentStatus}
        status={order.status}
        hasPromptpay={!!shop?.promptpayTarget}
        canCollect={hasStaffPermission(user, "pos_sell")}
        canRefund={hasStaffPermission(user, "pos_refund")}
      />
    </div>
  );
}
