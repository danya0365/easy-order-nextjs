"use client";

import { formatOrderLineOptions } from "@/src/domain/services/menu-options";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bike, Navigation, RefreshCw, StickyNote } from "lucide-react";

import { formatTime } from "@/src/presentation/lib/format-date";
import { orderNavigationUrl } from "@/src/domain/services/delivery-location";

import type {
  OrderChannel,
  FulfillmentType,
  OrderStatus,
  OrderWithItems,
  DeliveryStatus,
} from "@/src/domain/entities";

/** Rider option for the assign picker (availability + load + contact). */
export type RiderOption = RiderContactInfo;

const DELIVERY_KEY: Record<DeliveryStatus, "deliveryAssigned" | "deliveryPickedUp" | "deliveryDelivered"> = {
  assigned: "deliveryAssigned",
  picked_up: "deliveryPickedUp",
  delivered: "deliveryDelivered",
};

/** Order card data: the order plus the customer's shop-internal CRM note. */
export type QueueOrder = OrderWithItems & { customerNote?: string | null };
import {
  advanceOrderStatusAction,
  confirmOrderPaymentAction,
  loadMoreOrderHistoryAction,
} from "@/src/presentation/actions/order-actions";
import { assignRiderAction } from "@/src/presentation/actions/rider-actions";
import {
  RiderContactButtons,
  RiderStatusBadges,
  type RiderContactInfo,
} from "@/src/presentation/components/rider/RiderContact";
import { RiderAvatar } from "@/src/presentation/components/rider/RiderAvatar";
import { satangToBaht } from "@/src/presentation/lib/money";
import { cn } from "@/src/presentation/components/ui/cn";
import { Card } from "@/src/presentation/components/ui/Card";
import { Button } from "@/src/presentation/components/ui/Button";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { LoadMore } from "@/src/presentation/components/ui/LoadMore";
import { Modal } from "@/src/presentation/components/ui/Modal";
import { useToast } from "@/src/presentation/components/ui/Toast";

const ACTIVE_ORDER: OrderStatus[] = ["pending", "preparing", "ready"];

/** The status an order advances to via the primary "next" button. */
const NEXT_STATUS: Record<string, OrderStatus> = {
  pending: "preparing",
  preparing: "ready",
  ready: "completed",
};

const NEXT_LABEL_KEY: Record<string, "toPreparing" | "toReady" | "toCompleted"> = {
  pending: "toPreparing",
  preparing: "toReady",
  ready: "toCompleted",
};

const CHANNEL_KEY: Record<OrderChannel, "channelKiosk" | "channelCounter" | "channelOnline"> = {
  kiosk: "channelKiosk",
  counter: "channelCounter",
  online: "channelOnline",
};

const FULFILL_KEY: Record<FulfillmentType, "fulfillPickup" | "fulfillDelivery" | "fulfillDineIn"> = {
  pickup: "fulfillPickup",
  delivery: "fulfillDelivery",
  dine_in: "fulfillDineIn",
};

function OrderBadges({ order }: { order: QueueOrder }) {
  const t = useTranslations("order");
  return (
    <span className="flex flex-wrap justify-end gap-1">
      <Badge tone="neutral">{t(CHANNEL_KEY[order.channel])}</Badge>
      <Badge tone="neutral">{t(FULFILL_KEY[order.fulfillmentType])}</Badge>
    </span>
  );
}

const AUTO_REFRESH_MS = 15_000;

export function OrderQueue({
  activeOrders,
  historyInitial,
  historyCursor,
  riders = [],
  kds = false,
}: {
  activeOrders: QueueOrder[];
  historyInitial: QueueOrder[];
  historyCursor: string | null;
  riders?: RiderOption[];
  /** Focus-mode live queue display: summary counts, larger actions, no history. */
  kds?: boolean;
}) {
  const t = useTranslations("order");
  const router = useRouter();

  // Auto-refresh the queue so new orders surface without manual reload.
  useEffect(() => {
    const id = setInterval(() => router.refresh(), AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  const byStatus = (s: OrderStatus) =>
    activeOrders.filter((o) => o.status === s);

  return (
    <div className="flex flex-col gap-4">
      {kds && (
        <div className="grid grid-cols-3 gap-2">
          <KdsStat
            label={t("statusPending")}
            value={byStatus("pending").length}
            valueClassName="text-warning"
          />
          <KdsStat
            label={t("statusPreparing")}
            value={byStatus("preparing").length}
            valueClassName="text-brand-700"
          />
          <KdsStat
            label={t("statusReady")}
            value={byStatus("ready").length}
            valueClassName="text-success"
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">{t("autoRefreshHint")}</p>
        <Button variant="outline" size="sm" onClick={() => router.refresh()}>
          <RefreshCw className="size-4" />
          {t("refresh")}
        </Button>
      </div>

      {activeOrders.length === 0 ? (
        <EmptyState
          title={t("emptyQueueTitle")}
          description={t("emptyQueueDesc")}
        />
      ) : (
        ACTIVE_ORDER.map((status) => {
          const orders = byStatus(status);
          if (orders.length === 0) return null;
          return (
            <section key={status} className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold text-muted">
                {t(`status${cap(status)}` as StatusKey)} ({orders.length})
              </h2>
              {orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  riders={riders}
                  kds={kds}
                />
              ))}
            </section>
          );
        })
      )}

      {!kds && (
        <HistorySection
          initialItems={historyInitial}
          initialCursor={historyCursor}
        />
      )}
    </div>
  );
}

function KdsStat({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: number;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-2xl bg-card px-3 py-2.5 ring-1 ring-border">
      <p className="text-xs text-muted">{label}</p>
      <p
        className={cn(
          "text-2xl font-bold tabular-nums text-foreground",
          valueClassName,
        )}
      >
        {value}
      </p>
    </div>
  );
}

type StatusKey =
  | "statusPending"
  | "statusPreparing"
  | "statusReady"
  | "statusCompleted"
  | "statusCancelled";

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function OrderCard({
  order,
  riders = [],
  kds = false,
}: {
  order: QueueOrder;
  riders?: RiderOption[];
  kds?: boolean;
}) {
  const t = useTranslations("order");
  const tr = useTranslations("rider");
  const customerNote = order.customerNote;
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();

  function advance(to: OrderStatus) {
    start(async () => {
      const res = await advanceOrderStatusAction(order.id, to);
      if (res.error) toast.error(res.error || t("actionError"));
      else router.refresh();
    });
  }

  function confirmPayment() {
    start(async () => {
      const res = await confirmOrderPaymentAction(order.id);
      if (res.error) toast.error(res.error || t("actionError"));
      else router.refresh();
    });
  }

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  function cancel() {
    setCancelReason("");
    setCancelOpen(true);
  }
  function submitCancel() {
    start(async () => {
      const res = await advanceOrderStatusAction(order.id, "cancelled", cancelReason);
      if (res.error) toast.error(res.error || t("actionError"));
      else {
        setCancelOpen(false);
        router.refresh();
      }
    });
  }

  function assignRider(riderId: string) {
    if (!riderId) return;
    start(async () => {
      const res = await assignRiderAction(order.id, riderId);
      if (res.error) toast.error(res.error || t("actionError"));
      else {
        toast.success(tr("assigned"));
        router.refresh();
      }
    });
  }

  const next = NEXT_STATUS[order.status];
  const paid = order.paymentStatus === "paid";

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-2xl font-bold text-foreground">
            {t("orderNo", { no: order.orderNo })}
          </p>
          <p className="text-xs text-muted">{formatTime(order.createdAt)}</p>
        </div>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <OrderBadges order={order} />
          <Badge tone={paid ? "success" : "neutral"}>
            {paid ? t("paid") : t("unpaid")} ·{" "}
            {order.paymentMethod === "promptpay_qr"
              ? t("methodPromptpay")
              : order.paymentMethod === "tab"
                ? t("methodTab")
                : order.paymentMethod === "mixed"
                  ? t("methodMixed")
                  : order.paymentMethod === "transfer"
                    ? t("methodTransfer")
                    : t("methodCash")}
          </Badge>
        </span>
      </div>

      <ul className="mt-3 flex flex-col gap-1">
        {order.items.map((it) => (
          <li
            key={it.id}
            className="flex items-center justify-between gap-2 text-sm text-foreground"
          >
            <span className="min-w-0">
              <span className="block truncate">
                {it.nameSnapshot} ×{it.quantity}
              </span>
              {it.options?.length > 0 && (
                <span className="block text-xs text-muted" data-testid="order-line-options">
                  {formatOrderLineOptions(it.options)}
                </span>
              )}
            </span>
            <span className="shrink-0 text-muted">
              {satangToBaht(it.lineTotalSatang)}
            </span>
          </li>
        ))}
      </ul>

      {order.note && (
        <p className="mt-2 rounded-lg bg-muted-surface px-3 py-2 text-sm text-foreground">
          {t("noteLabel")}: {order.note}
        </p>
      )}

      {(order.customerName || order.customerPhone) && (
        <p className="mt-2 rounded-lg bg-muted-surface px-3 py-2 text-sm text-foreground">
          {t("customerLabel")}:{" "}
          {[order.customerName, order.customerPhone]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}

      {customerNote && order.customerId && (
        kds ? (
          <p className="mt-2 flex items-start gap-2 rounded-lg bg-warning-surface px-3 py-2 text-sm text-foreground">
            <StickyNote className="mt-0.5 size-4 shrink-0 text-warning" />
            <span className="min-w-0 break-words">{customerNote}</span>
          </p>
        ) : (
          <Link
            href={`/shop/customers/${order.customerId}`}
            className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            <StickyNote className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">{customerNote}</span>
          </Link>
        )
      )}

      {order.deliveryAddress && (
        <p className="mt-2 rounded-lg bg-muted-surface px-3 py-2 text-sm text-foreground">
          {t("deliveryAddressLabel")}: {order.deliveryAddress}
          {order.deliveryLandmark && (
            <span className="block text-muted">
              {t("deliveryLandmarkLabel")}: {order.deliveryLandmark}
            </span>
          )}
        </p>
      )}

      {order.fulfillmentType === "delivery" &&
        order.status !== "cancelled" &&
        orderNavigationUrl(order) && (
          <a
            href={orderNavigationUrl(order) as string}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="order-navigate"
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-base font-bold text-white transition hover:bg-blue-700"
          >
            <Navigation className="size-5" /> {t("navigate")}
          </a>
        )}

      {order.fulfillmentType === "delivery" && order.status !== "cancelled" && (
        <div className="mt-2 flex flex-col gap-1 rounded-lg border border-border px-3 py-2 text-sm">
          <span className="flex items-center gap-2 font-medium text-foreground">
            <Bike className="size-4 shrink-0" />
            {order.deliveryStatus ? tr(DELIVERY_KEY[order.deliveryStatus]) : tr("deliveryNone")}
            {order.codCollected && <Badge tone="success">{tr("codCollected")}</Badge>}
          </span>
          {kds ? (
            (() => {
              const r = riders.find((x) => x.id === order.riderId);
              return r ? (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <RiderAvatar rider={r} size={28} />
                    {r.name}
                  </span>
                  <RiderContactButtons rider={r} />
                </div>
              ) : null;
            })()
          ) : (order.deliveryStatus === null || order.deliveryStatus === "assigned") ? (
            riders.length === 0 ? (
              <Link href="/shop/riders" className="text-xs text-brand-700 underline">
                {tr("addRiderLink")}
              </Link>
            ) : (
              <ul className="flex flex-col divide-y divide-border" data-testid="assign-rider" aria-label={tr("pickRider")}>
                {riders.map((r) => {
                  const current = order.riderId === r.id;
                  return (
                    <li key={r.id} className="flex flex-col gap-1.5 py-2" data-testid="rider-option">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <RiderAvatar rider={r} size={32} />
                          <span className="truncate font-medium text-foreground">{r.name}</span>
                        </span>
                        {current ? (
                          <Badge tone="success">{tr("current")}</Badge>
                        ) : (
                          <Button size="sm" variant="outline" disabled={pending} onClick={() => assignRider(r.id)} data-testid="assign-rider-btn">
                            {tr("assign")}
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <RiderStatusBadges rider={r} />
                        <RiderContactButtons rider={r} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            (() => {
              const r = riders.find((x) => x.id === order.riderId);
              return r ? (
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <RiderAvatar rider={r} size={28} />
                    {r.name}
                  </span>
                  <RiderContactButtons rider={r} />
                </div>
              ) : null;
            })()
          )}
        </div>
      )}

      <p className="mt-2 text-xs text-muted">
        {order.performedByEmail
          ? `${t("placedByLabel")}: ${order.performedByEmail}`
          : t("selfServeTag")}
      </p>

      <p className="mt-3 text-right text-lg font-semibold text-foreground">
        {t("total", { amount: satangToBaht(order.totalSatang) })}
      </p>

      <div
        className={cn(
          "mt-3 flex flex-wrap items-center gap-2",
          kds && "mt-4",
        )}
      >
        {next && (
          <Button
            size={kds ? "lg" : "md"}
            className={kds ? "flex-1" : undefined}
            onClick={() => advance(next)}
            disabled={pending}
          >
            {t(NEXT_LABEL_KEY[order.status])}
          </Button>
        )}
        {!paid && order.paymentMethod !== "tab" && (
          <Button
            variant="outline"
            size={kds ? "lg" : "md"}
            className={kds ? "flex-1" : undefined}
            onClick={confirmPayment}
            disabled={pending}
          >
            {t("confirmPayment")}
          </Button>
        )}
        {order.status !== "completed" && order.status !== "cancelled" && (
          <Button
            variant="ghost"
            size={kds ? "sm" : "md"}
            onClick={cancel}
            disabled={pending}
          >
            {t("cancel")}
          </Button>
        )}
      </div>
      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={t("cancelConfirmTitle")}
        footer={
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCancelOpen(false)} disabled={pending}>
              {t("cancelKeep")}
            </Button>
            <Button type="button" variant="danger" size="sm" onClick={submitCancel} disabled={pending || cancelReason.trim().length < 2}>
              {t("cancelConfirmLabel")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t("cancelConfirmMessage")}</p>
        <textarea
          className="mt-2 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          rows={2}
          maxLength={200}
          value={cancelReason}
          placeholder={t("cancelReasonPlaceholder")}
          onChange={(e) => setCancelReason(e.target.value)}
        />
      </Modal>
    </Card>
  );
}

function HistorySection({
  initialItems,
  initialCursor,
}: {
  initialItems: QueueOrder[];
  initialCursor: string | null;
}) {
  const t = useTranslations("order");
  const [open, setOpen] = useState(false);

  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-left text-sm font-semibold text-foreground"
        aria-expanded={open}
      >
        {t("historyTitle")}
        <span className="text-muted">{open ? "−" : "+"}</span>
      </button>

      {open && (
        <div className="mt-3">
          {initialItems.length === 0 ? (
            <p className="text-sm text-muted">{t("historyEmpty")}</p>
          ) : (
            <LoadMore<QueueOrder>
              initialItems={initialItems}
              initialCursor={initialCursor}
              loadMore={(cursor) => loadMoreOrderHistoryAction(cursor)}
              getKey={(o) => o.id}
              renderItem={(o) => (
                <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium text-foreground">
                      {t("orderNo", { no: o.orderNo })}
                    </span>
                    <span className="truncate text-xs text-muted">
                      {o.performedByEmail
                        ? `${t("placedByLabel")}: ${o.performedByEmail}`
                        : o.channel === "online"
                          ? t("channelOnline")
                          : t("selfServeTag")}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-muted">
                      {satangToBaht(o.totalSatang)}
                    </span>
                    <OrderBadges order={o} />
                    <Badge tone={o.status === "completed" ? "success" : "neutral"}>
                      {t(`status${cap(o.status)}` as StatusKey)}
                    </Badge>
                  </span>
                </li>
              )}
            />
          )}
        </div>
      )}
    </Card>
  );
}

