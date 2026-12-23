"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlarmClock,
  CheckCircle2,
  Clock,
  Gamepad2,
  Play,
  Square,
  TimerReset,
  XCircle,
} from "lucide-react";

import type {
  RentalResource,
  RentalSessionView,
} from "@/src/domain/entities";
import {
  cancelRentalSessionAction,
  stopRentalSessionAction,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import {
  ExtendSessionModal,
  SettleSessionModal,
  StartSessionModal,
} from "./RentalSessionModals";

export interface RentalBoardData {
  resources: RentalResource[];
  activeSessions: RentalSessionView[];
  unsettledSessions: RentalSessionView[];
  recentSessions: RentalSessionView[];
}

type MobileTab = "machines" | "unsettled" | "recent";

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${h}:${pad(m)}:${pad(s)}`;
}

export function RentalBoard({
  board,
  hasPromptpay,
}: {
  board: RentalBoardData;
  hasPromptpay: boolean;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const [mobileTab, setMobileTab] = useState<MobileTab>("machines");

  const [startResourceId, setStartResourceId] = useState<string | null>(null);
  const [extendSession, setExtendSession] = useState<RentalSessionView | null>(
    null,
  );
  const [settleSession, setSettleSession] = useState<RentalSessionView | null>(
    null,
  );

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const id = window.setInterval(tick, 1000);
    const frame = window.requestAnimationFrame(tick);
    return () => {
      window.clearInterval(id);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  const activeByResource = new Map<string, RentalSessionView>();
  for (const s of board.activeSessions) {
    activeByResource.set(s.resourceId, s);
  }
  const visibleResources = board.resources.filter(
    (r) => r.isActive || activeByResource.has(r.id),
  );
  const freeCount = visibleResources.filter(
    (r) => !activeByResource.has(r.id),
  ).length;
  const busyCount = visibleResources.length - freeCount;
  const unsettledCount = board.unsettledSessions.length;
  const recentCount = board.recentSessions.length;
  const effectiveMobileTab: MobileTab =
    (mobileTab === "unsettled" && unsettledCount === 0) ||
    (mobileTab === "recent" && recentCount === 0)
      ? "machines"
      : mobileTab;

  const mobileTabs: { id: MobileTab; label: string; count: number }[] = [
    {
      id: "machines",
      label: t("boardTabMachines"),
      count: visibleResources.length,
    },
    ...(unsettledCount > 0
      ? [
          {
            id: "unsettled" as const,
            label: t("boardTabUnsettled"),
            count: unsettledCount,
          },
        ]
      : []),
    ...(recentCount > 0
      ? [
          {
            id: "recent" as const,
            label: t("boardTabRecent"),
            count: recentCount,
          },
        ]
      : []),
  ];

  function refresh() {
    router.refresh();
  }

  function handleStop(session: RentalSessionView) {
    start(async () => {
      const res = await stopRentalSessionAction(session.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(
          t("stoppedToast", {
            amount: satangToBaht(res.chargeSatang ?? 0),
          }),
        );
        refresh();
      }
    });
  }

  function handleCancel(session: RentalSessionView) {
    if (!window.confirm(t("cancelConfirm"))) return;
    start(async () => {
      const res = await cancelRentalSessionAction(session.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("cancelledToast"));
        refresh();
      }
    });
  }

  const startResource = startResourceId
    ? board.resources.find((r) => r.id === startResourceId) ?? null
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {mobileTabs.length > 1 && (
        <div
          role="tablist"
          aria-label={t("moduleNavAria")}
          className="flex shrink-0 items-center gap-1 overflow-x-auto rounded-full border border-border bg-card p-1 lg:hidden"
        >
          {mobileTabs.map((tab) => {
            const active = effectiveMobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileTab(tab.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition",
                  active
                    ? "bg-brand-500 text-on-brand"
                    : "text-muted hover:bg-muted-surface hover:text-foreground",
                )}
              >
                {tab.label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[10px] font-semibold",
                    active
                      ? "bg-card/20 text-on-brand"
                      : "bg-muted-surface text-muted",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <section
          className={cn(
            "flex min-h-0 flex-col rounded-2xl bg-card p-3 shadow-sm ring-1 ring-border",
            effectiveMobileTab !== "machines" && "hidden lg:flex",
          )}
        >
          <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Gamepad2 className="size-4 text-muted" />
              {t("machinesTitle")}
            </h2>
            {visibleResources.length > 0 && (
              <span className="text-xs text-muted">
                {t("boardSummary", { free: freeCount, busy: busyCount })}
              </span>
            )}
          </div>

          {visibleResources.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted">
              {t("emptyResources")}
            </p>
          ) : (
            <div className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {visibleResources.map((r) => {
                const active = activeByResource.get(r.id);
                if (!active) {
                  return (
                    <Card key={r.id} className="flex flex-col gap-2 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Gamepad2 className="size-4 shrink-0 text-muted" />
                            <p className="truncate text-sm font-semibold text-foreground">
                              {r.name}
                            </p>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted">
                            ฿{satangToBaht(r.hourlyRateSatang)}
                            {t("perHour")} ·{" "}
                            {t("minimumShort", {
                              minutes: r.minimumMinutes,
                            })}
                          </p>
                        </div>
                        <Badge tone="success">{t("free")}</Badge>
                      </div>
                      <Button
                        size="sm"
                        className="self-start"
                        onClick={() => setStartResourceId(r.id)}
                      >
                        <Play className="size-3.5" />
                        {t("startSession")}
                      </Button>
                    </Card>
                  );
                }

                const startedMs = Date.parse(active.startedAt);
                const elapsed =
                  nowMs !== null ? Math.max(0, nowMs - startedMs) : 0;
                const plannedMs = active.plannedEndAt
                  ? Date.parse(active.plannedEndAt)
                  : null;
                const overtime =
                  nowMs !== null && plannedMs !== null && nowMs > plannedMs;

                return (
                  <Card
                    key={r.id}
                    className="flex flex-col gap-2 p-3 ring-brand-300"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Gamepad2 className="size-4 shrink-0 text-muted" />
                          <p className="truncate text-sm font-semibold text-foreground">
                            {active.resourceName}
                          </p>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          ฿{satangToBaht(active.rateSnapshotSatang)}
                          {t("perHour")}
                          {active.customerName
                            ? ` · ${active.customerName}`
                            : ""}
                          {active.customerPhone
                            ? ` · ${active.customerPhone}`
                            : ""}
                        </p>
                      </div>
                      <Badge tone={overtime ? "warning" : "brand"}>
                        {overtime ? t("overtime") : t("busy")}
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl bg-muted-surface/60 px-2.5 py-1.5">
                      <Clock className="size-3.5 shrink-0 text-muted" />
                      <span
                        className="font-mono text-base font-semibold text-foreground"
                        data-testid="rental-timer"
                      >
                        {nowMs === null ? "--:--:--" : formatClock(elapsed)}
                      </span>
                      {plannedMs !== null && (
                        <span
                          className={cn(
                            "ml-auto truncate text-[11px]",
                            overtime ? "text-error" : "text-muted",
                          )}
                        >
                          {overtime
                            ? t("overtimeBy", {
                                clock: formatClock(
                                  Math.max(0, (nowMs ?? plannedMs) - plannedMs),
                                ),
                              })
                            : t("plannedUntil", {
                                time: formatTime(active.plannedEndAt!),
                              })}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setExtendSession(active)}
                      >
                        <TimerReset className="size-3.5" />
                        {t("extend")}
                      </Button>
                      <Button
                        size="sm"
                        loading={pending}
                        onClick={() => handleStop(active)}
                      >
                        <Square className="size-3.5" />
                        {t("stop")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => handleCancel(active)}
                      >
                        <XCircle className="size-3.5" />
                        {t("cancelSession")}
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <div
          className={cn(
            "flex min-h-0 flex-col gap-3",
            effectiveMobileTab === "machines" && "hidden lg:flex",
          )}
        >
          {unsettledCount > 0 && (
            <section
              className={cn(
                "flex min-h-0 flex-1 flex-col rounded-2xl bg-card p-3 shadow-sm ring-1 ring-border",
                effectiveMobileTab !== "unsettled" && "hidden lg:flex",
              )}
            >
              <h2 className="mb-2 flex shrink-0 items-center gap-2 text-sm font-semibold text-foreground">
                <AlarmClock className="size-4 text-muted" />
                {t("unsettledTitle")}
              </h2>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
                {board.unsettledSessions.map((s) => (
                  <Card key={s.id} className="flex flex-col gap-2 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {s.resourceName}
                          </p>
                          <Badge tone="warning">{t("awaitingPayment")}</Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {formatDateTime(s.startedAt)} –{" "}
                          {s.endedAt ? formatTime(s.endedAt) : "—"}
                          {s.customerName ? ` · ${s.customerName}` : ""}
                        </p>
                        <p className="mt-1 text-xs text-foreground">
                          {t("durationLabel", {
                            minutes: s.durationMinutes ?? 0,
                          })}{" "}
                          ·{" "}
                          <strong>
                            ฿{satangToBaht(s.chargeSatang ?? 0)}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => setSettleSession(s)}
                      >
                        <CheckCircle2 className="size-3.5" />
                        {t("settle")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => handleCancel(s)}
                      >
                        <XCircle className="size-3.5" />
                        {t("cancelSession")}
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {recentCount > 0 && (
            <section
              className={cn(
                "flex min-h-0 flex-1 flex-col rounded-2xl bg-card p-3 shadow-sm ring-1 ring-border",
                effectiveMobileTab !== "recent" && "hidden lg:flex",
              )}
            >
              <h2 className="mb-2 shrink-0 text-sm font-semibold text-foreground">
                {t("recentTitle")}
              </h2>
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-card text-[11px] text-muted">
                    <tr className="border-b border-border">
                      <th className="px-2 py-1.5 font-medium">
                        {t("recentMachine")}
                      </th>
                      <th className="px-2 py-1.5 font-medium">
                        {t("recentStarted")}
                      </th>
                      <th className="px-2 py-1.5 font-medium">
                        {t("recentStatus")}
                      </th>
                      <th className="px-2 py-1.5 text-right font-medium">
                        {t("recentCharge")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {board.recentSessions.map((s) => (
                      <tr
                        key={s.id}
                        className="border-b border-border last:border-0"
                      >
                        <td className="max-w-28 px-2 py-1.5 text-foreground">
                          <span className="block truncate">
                            {s.resourceName}
                          </span>
                          {s.customerName && (
                            <span className="block truncate text-[11px] text-muted">
                              {s.customerName}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-muted">
                          {formatDateTime(s.startedAt)}
                        </td>
                        <td className="px-2 py-1.5">
                          <Badge
                            tone={
                              s.status === "active"
                                ? "brand"
                                : s.status === "ended"
                                  ? s.orderId
                                    ? "success"
                                    : "warning"
                                  : "neutral"
                            }
                          >
                            {s.status === "active"
                              ? t("busy")
                              : s.status === "cancelled"
                                ? t("statusCancelled")
                                : s.orderId
                                  ? t("statusPaid")
                                  : t("awaitingPayment")}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right text-foreground">
                          {s.chargeSatang !== null
                            ? `฿${satangToBaht(s.chargeSatang)}`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>

      <StartSessionModal
        resource={startResource}
        onClose={() => setStartResourceId(null)}
        onDone={() => {
          setStartResourceId(null);
          refresh();
        }}
      />

      <ExtendSessionModal
        key={extendSession ? `extend-${extendSession.id}` : "extend-closed"}
        session={extendSession}
        onClose={() => setExtendSession(null)}
        onDone={() => {
          setExtendSession(null);
          refresh();
        }}
      />

      <SettleSessionModal
        key={settleSession ? `settle-${settleSession.id}` : "settle-closed"}
        target={
          settleSession
            ? {
                sessionId: settleSession.id,
                resourceName: settleSession.resourceName,
                durationMinutes: settleSession.durationMinutes ?? 0,
                chargeSatang: settleSession.chargeSatang ?? 0,
                customerId: settleSession.customerId,
              }
            : null
        }
        hasPromptpay={hasPromptpay}
        onClose={() => setSettleSession(null)}
        onDone={() => {
          setSettleSession(null);
          refresh();
        }}
      />
    </div>
  );
}
