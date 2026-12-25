import { getTranslations } from "next-intl/server";
import { History } from "lucide-react";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { container } from "@/src/infrastructure/di/container";
import { GetCustomerOrderHistoryUseCase } from "@/src/application/use-cases/member/GetCustomerOrderHistoryUseCase";
import type { OrderStatus } from "@/src/domain/entities";
import { formatDateTime } from "@/src/presentation/lib/format-date";
import { satangToBaht } from "@/src/presentation/lib/money";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card } from "@/src/presentation/components/ui/Card";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

export const dynamic = "force-dynamic";

const STATUS_KEY = {
  pending: "memberStatusPending",
  preparing: "memberStatusPreparing",
  ready: "memberStatusReady",
  completed: "memberStatusCompleted",
  cancelled: "memberStatusCancelled",
} as const satisfies Record<OrderStatus, string>;

const STATUS_TONE: Record<OrderStatus, "warning" | "success" | "neutral"> = {
  pending: "warning",
  preparing: "warning",
  ready: "success",
  completed: "neutral",
  cancelled: "neutral",
};

export default async function KioskMemberHistoryPage() {
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const t = await getTranslations("kiosk");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          title={t("moduleUnavailableTitle")}
          description={t("moduleUnavailableDesc")}
        />
      </div>
    );
  }

  const token = await getMemberToken(shop.slug);
  const device = token
    ? await container.customerDeviceRepository.findByToken(token)
    : null;
  const bound =
    device &&
    device.customer.shopId === shop.id &&
    !device.customer.blockedAt
      ? device
      : null;

  if (!bound) {
    return (
      <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
        <KioskBackLink href="/kiosk/member" label={t("memberBack")} />
        <div className="mt-4">
          <EmptyState
            icon={<History />}
            title={t("memberUnboundTitle")}
            description={t("memberUnboundDesc")}
          />
        </div>
      </div>
    );
  }

  const history = await new GetCustomerOrderHistoryUseCase(
    container.shopRepository,
    container.customerDeviceRepository,
    container.orderRepository,
  ).execute(shop.slug, token, { limit: 30 });
  const orders = history?.orders.items ?? [];

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
      <KioskBackLink href="/kiosk/member" label={t("memberBack")} />
      <div className="mb-3 mt-2">
        <h1 className="text-xl font-bold text-foreground">
          {t("memberHistoryTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          {t("memberHistorySubtitle", {
            name:
              bound.customer.displayName ||
              bound.customer.phone ||
              t("memberNoName"),
          })}
        </p>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          icon={<History />}
          title={t("memberHistoryEmptyTitle")}
          description={t("memberHistoryEmptyDesc")}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {orders.map((order) => (
            <li key={order.id} data-testid="kiosk-history-order">
              <Card className="flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground">
                      {t("memberOrderNo", { no: order.orderNo })}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatDateTime(order.createdAt)}
                    </p>
                  </div>
                  <Badge tone={STATUS_TONE[order.status]}>
                    {t(STATUS_KEY[order.status])}
                  </Badge>
                </div>
                {order.items.length > 0 && (
                  <p className="truncate text-sm text-foreground">
                    {order.items
                      .slice(0, 3)
                      .map((item) => `${item.nameSnapshot} ×${item.quantity}`)
                      .join(", ")}
                    {order.items.length > 3
                      ? ` +${order.items.length - 3}`
                      : ""}
                  </p>
                )}
                <p className="text-right text-base font-semibold text-foreground">
                  ฿{satangToBaht(order.totalSatang)}
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
