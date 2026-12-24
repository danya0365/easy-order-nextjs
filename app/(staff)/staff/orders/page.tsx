import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ClipboardList, Monitor } from "lucide-react";

import { hasStaffPermission } from "@/src/domain/types/permissions";
import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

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

/** Staff order lookup: recent bills to collect payment on or refund. */
export default async function StaffOrdersPage() {
  const { user, shopId } = await requireStaffPagePermission(
    "pos_sell",
    "pos_refund",
    "pos_shift",
    "credit_collect",
  );
  const canKds = hasStaffPermission(user, "pos_sell");
  const [tPos, tOrder] = await Promise.all([
    getTranslations("pos"),
    getTranslations("order"),
  ]);
  const [active, history] = await Promise.all([
    container.orderRepository.listActiveByShop(shopId),
    container.orderRepository.pageHistoryByShop(shopId, { limit: 50 }),
  ]);
  const orders = [...active, ...history.items].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {tPos("staffOrdersTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            {tPos("staffOrdersSubtitle")}
          </p>
        </div>
        {canKds && (
          <Link
            href="/staff/orders/kds"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <Monitor className="size-4" />
            {tOrder("kdsEnter")}
          </Link>
        )}
      </div>

      <Card>
        <CardHeader title={tOrder("historyTitle")} />
        {orders.length === 0 ? (
          <EmptyState
            icon={<ClipboardList />}
            title={tPos("staffOrdersEmpty")}
          />
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {orders.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/staff/orders/${o.id}`}
                  className="flex items-center justify-between gap-3 py-3 transition hover:opacity-80"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">
                      {tOrder("orderNo", { no: o.orderNo })}
                      <span className="ml-2 text-xs font-normal text-muted">
                        {formatDateTime(o.createdAt)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {tOrder(`status${cap(o.status)}` as StatusKey)} ·{" "}
                      {tOrder("items", { count: o.items.length })}
                      {o.customerName ? ` · ${o.customerName}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="font-semibold text-foreground">
                      ฿{satangToBaht(o.totalSatang)}
                    </span>
                    <Badge
                      tone={o.paymentStatus === "paid" ? "success" : "warning"}
                    >
                      {o.paymentStatus === "paid"
                        ? tOrder("paid")
                        : tOrder("unpaid")}
                    </Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
