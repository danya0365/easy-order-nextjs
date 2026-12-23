"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlarmClock,
  CalendarClock,
  CheckCircle2,
  Gamepad2,
  Play,
  Square,
  Sun,
  TimerReset,
  UserX,
  Wallet,
  XCircle,
} from "lucide-react";

import type {
  RentalBookingView,
  RentalResource,
  RentalSessionView,
} from "@/src/domain/entities";
import {
  cancelRentalSessionAction,
  checkInRentalBookingAction,
  markRentalBookingNoShowAction,
  stopRentalSessionAction,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";
import {
  ExtendSessionModal,
  SettleSessionModal,
  StartSessionModal,
  type RentalSettleTarget,
} from "./RentalSessionModals";

export interface RentalAttendantBoardData {
  resources: RentalResource[];
  activeSessions: RentalSessionView[];
  unsettledSessions: RentalSessionView[];
  todayBookings: RentalBookingView[];
}

interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
}

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> };
};

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${h}:${pad(m)}:${pad(s)}`;
}

function sessionToTarget(s: RentalSessionView): RentalSettleTarget {
  return {
    sessionId: s.id,
    resourceName: s.resourceName,
    durationMinutes: s.durationMinutes ?? 0,
    chargeSatang: s.chargeSatang ?? 0,
    customerId: s.customerId,
  };
}

const BOOKING_SOON_MS = 30 * 60_000;

interface MachineBookingNotice {
  booking: RentalBookingView;
  due: boolean;
}

/**
 * Earliest confirmed (`booked`) booking on a machine that is due now or starts
 * within 30 minutes — used to warn/confirm before starting a walk-in session.
 */
function machineBookingNotice(
  bookings: RentalBookingView[],
  resourceId: string,
  nowMs: number | null,
): MachineBookingNotice | null {
  if (nowMs === null) return null;
  let hit: MachineBookingNotice | null = null;
  for (const b of bookings) {
    if (b.resourceId !== resourceId || b.status !== "booked") continue;
    const startsMs = Date.parse(b.startsAt);
    const endsMs = Date.parse(b.endsAt);
    const due = startsMs <= nowMs && nowMs < endsMs;
    const soon = startsMs > nowMs && startsMs - nowMs <= BOOKING_SOON_MS;
    if (!due && !soon) continue;
    if (!hit || startsMs < Date.parse(hit.booking.startsAt)) {
      hit = { booking: b, due };
    }
  }
  return hit;
}

function BookingNoticeLine({ notice }: { notice: MachineBookingNotice }) {
  const t = useTranslations("rental");
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold",
        notice.due
          ? "bg-muted-surface/60 text-warning"
          : "bg-muted-surface/60 text-muted",
      )}
    >
      <CalendarClock className="size-3.5 shrink-0" />
      {notice.due
        ? t("machineBookingDue", {
            start: formatTime(notice.booking.startsAt),
            end: formatTime(notice.booking.endsAt),
          })
        : t("machineBookingSoon", {
            start: formatTime(notice.booking.startsAt),
            end: formatTime(notice.booking.endsAt),
          })}
    </p>
  );
}

/**
 * Counter-tablet focus screen for the game-shop attendant: every machine at a
 * glance, one tap to start, stop+collect, stop-only, or extend, plus today's
 * bookings ready to check in. No settings or module nav — the FocusShell top
 * bar only has an explicit way back.
 */
export function RentalAttendantBoard({
  board,
  hasPromptpay,
}: {
  board: RentalAttendantBoardData;
  hasPromptpay: boolean;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [startResourceId, setStartResourceId] = useState<string | null>(null);
  const [extendSession, setExtendSession] = useState<RentalSessionView | null>(
    null,
  );
  const [settleTarget, setSettleTarget] = useState<RentalSettleTarget | null>(
    null,
  );

  const [wakeLockOn, setWakeLockOn] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const id = window.setInterval(tick, 1000);
    const frame = window.requestAnimationFrame(tick);
    return () => {
      window.clearInterval(id);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  // Keep the counter tablet in sync with another device / timer changes.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [router]);

  useEffect(() => {
    return () => {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        void wakeLockRef.current.release().catch(() => {});
      }
      wakeLockRef.current = null;
    };
  }, []);

  async function toggleWakeLock() {
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) {
      toast.info(t("wakeLockUnsupported"));
      return;
    }
    const current = wakeLockRef.current;
    if (current && !current.released) {
      await current.release().catch(() => {});
      wakeLockRef.current = null;
      setWakeLockOn(false);
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockOn(true);
    } catch {
      wakeLockRef.current = null;
      setWakeLockOn(false);
    }
  }

  function refresh() {
    router.refresh();
  }

  function run(key: string, fn: () => Promise<void>) {
    if (busyKey) return;
    setBusyKey(key);
    start(async () => {
      try {
        await fn();
      } finally {
        setBusyKey(null);
      }
    });
  }

  function handleStop(session: RentalSessionView, andSettle: boolean) {
    run(`${andSettle ? "stop-pay" : "stop-only"}:${session.id}`, async () => {
      const res = await stopRentalSessionAction(session.id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        t("stoppedToast", {
          amount: satangToBaht(res.chargeSatang ?? 0),
        }),
      );
      refresh();
      if (andSettle) {
        setSettleTarget({
          sessionId: session.id,
          resourceName: session.resourceName,
          durationMinutes: res.durationMinutes ?? 0,
          chargeSatang: res.chargeSatang ?? 0,
          customerId: session.customerId,
        });
      }
    });
  }

  function handleCancel(session: RentalSessionView) {
    if (!window.confirm(t("cancelConfirm"))) return;
    run(`cancel:${session.id}`, async () => {
      const res = await cancelRentalSessionAction(session.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("cancelledToast"));
        refresh();
      }
    });
  }

  function handleCheckIn(booking: RentalBookingView) {
    if (!window.confirm(t("bookingCheckInConfirm"))) return;
    run(`checkin:${booking.id}`, async () => {
      const res = await checkInRentalBookingAction(booking.id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("bookingCheckedInToast"));
      refresh();
    });
  }

  function handleNoShow(booking: RentalBookingView) {
    if (!window.confirm(t("bookingNoShowConfirm"))) return;
    run(`noshow:${booking.id}`, async () => {
      const res = await markRentalBookingNoShowAction(booking.id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("bookingNoShowToast"));
      refresh();
    });
  }

  function requestStart(resource: RentalResource) {
    const notice = machineBookingNotice(
      board.todayBookings,
      resource.id,
      nowMs,
    );
    if (notice) {
      const ok = window.confirm(
        t("startOverrideBookingConfirm", {
          start: formatTime(notice.booking.startsAt),
          end: formatTime(notice.booking.endsAt),
        }),
      );
      if (!ok) return;
    }
    setStartResourceId(resource.id);
  }

  const activeByResource = new Map<string, RentalSessionView>();
  for (const s of board.activeSessions) activeByResource.set(s.resourceId, s);
  const visibleResources = board.resources.filter(
    (r) => r.isActive || activeByResource.has(r.id),
  );
  const freeCount = visibleResources.filter(
    (r) => !activeByResource.has(r.id),
  ).length;
  const busyCount = board.activeSessions.length;
  const overtimeCount = board.activeSessions.filter((s) => {
    if (nowMs === null || !s.plannedEndAt) return false;
    return nowMs > Date.parse(s.plannedEndAt);
  }).length;
  const awaitingCount = board.unsettledSessions.length;
  const anyBusy = pending || busyKey !== null;

  const startResource = startResourceId
    ? board.resources.find((r) => r.id === startResourceId) ?? null
    : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t("free")} value={freeCount} />
        <Stat
          label={t("busy")}
          value={busyCount}
          valueClassName="text-brand-700"
        />
        <Stat
          label={t("overtime")}
          value={overtimeCount}
          valueClassName={overtimeCount > 0 ? "text-error" : undefined}
        />
        <Stat
          label={t("awaitingPayment")}
          value={awaitingCount}
          valueClassName={awaitingCount > 0 ? "text-warning" : undefined}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <CalendarClock className="size-4 text-muted" />
          {t("attendantBookingsTitle")}
          {board.todayBookings.length > 0 && (
            <Badge tone="brand">{board.todayBookings.length}</Badge>
          )}
        </h2>
        {board.todayBookings.length === 0 ? (
          <Card>
            <p className="py-4 text-center text-sm text-muted">
              {t("attendantBookingsEmpty")}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {board.todayBookings.map((b) => {
              const startsMs = Date.parse(b.startsAt);
              const dueNow =
                b.status === "booked" && nowMs !== null && nowMs >= startsMs;
              const canNoShow =
                b.status === "booked" && nowMs !== null && nowMs >= startsMs;
              return (
                <Card
                  key={b.id}
                  className={cn(
                    "flex flex-col gap-3",
                    dueNow && "ring-warning",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-base font-semibold tabular-nums text-foreground">
                        {formatTime(b.startsAt)}–{formatTime(b.endsAt)}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                        <Gamepad2 className="size-3.5 shrink-0" />
                        <span className="truncate">{b.resourceName}</span>
                      </p>
                      <p className="mt-1 truncate text-sm text-foreground">
                        {b.customerName} · {b.customerPhone}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge
                        tone={
                          b.status === "booked"
                            ? "brand"
                            : b.status === "pending"
                              ? "warning"
                              : "success"
                        }
                      >
                        {t(
                          b.status === "booked"
                            ? "bookingStatusBooked"
                            : b.status === "pending"
                              ? "bookingStatusPending"
                              : "bookingStatusSeated",
                        )}
                      </Badge>
                      {dueNow && (
                        <span className="text-xs font-medium text-warning">
                          {t("bookingDueNow")}
                        </span>
                      )}
                    </div>
                  </div>
                  {b.note && (
                    <p className="truncate text-xs text-muted">{b.note}</p>
                  )}
                  {b.status === "booked" && (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        size="lg"
                        className="flex-1"
                        loading={busyKey === `checkin:${b.id}`}
                        disabled={anyBusy}
                        onClick={() => handleCheckIn(b)}
                      >
                        <CheckCircle2 className="size-4" />
                        {t("bookingCheckIn")}
                      </Button>
                      {canNoShow && (
                        <Button
                          size="lg"
                          variant="outline"
                          loading={busyKey === `noshow:${b.id}`}
                          disabled={anyBusy}
                          onClick={() => handleNoShow(b)}
                        >
                          <UserX className="size-4" />
                          {t("bookingNoShowRelease")}
                        </Button>
                      )}
                    </div>
                  )}
                  {b.status === "pending" && (
                    <p className="text-xs text-muted">
                      {t("bookingPendingOwnerHint")}
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">
            {t("machinesTitle")}
          </h2>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={toggleWakeLock}
            aria-pressed={wakeLockOn}
          >
            <Sun className="size-3.5" />
            {wakeLockOn ? t("wakeLockOff") : t("wakeLockOn")}
          </Button>
        </div>

        {visibleResources.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">
              {t("emptyResources")}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleResources.map((r) => {
              const active = activeByResource.get(r.id);
              const bookingNotice = machineBookingNotice(
                board.todayBookings,
                r.id,
                nowMs,
              );
              if (!active) {
                return (
                  <Card key={r.id} className="flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Gamepad2 className="size-4 shrink-0 text-muted" />
                          <p className="truncate text-base font-semibold text-foreground">
                            {r.name}
                          </p>
                        </div>
                        <p className="mt-0.5 text-sm text-muted">
                          ฿{satangToBaht(r.hourlyRateSatang)}
                          {t("perHour")} ·{" "}
                          {t("minimumShort", {
                            minutes: r.minimumMinutes,
                          })}
                        </p>
                      </div>
                      <Badge tone="success">{t("free")}</Badge>
                    </div>
                    {bookingNotice && (
                      <BookingNoticeLine notice={bookingNotice} />
                    )}
                    <Button
                      size="lg"
                      fullWidth
                      disabled={anyBusy}
                      onClick={() => requestStart(r)}
                    >
                      <Play className="size-4" />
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
                  className={cn(
                    "flex flex-col gap-3",
                    overtime ? "ring-error" : "ring-brand-300",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Gamepad2 className="size-4 shrink-0 text-muted" />
                        <p className="truncate text-base font-semibold text-foreground">
                          {active.resourceName}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-muted">
                        ฿{satangToBaht(active.rateSnapshotSatang)}
                        {t("perHour")}
                        {active.customerName || active.customerPhone
                          ? ` · ${active.customerName ?? ""}${active.customerPhone ? ` ${active.customerPhone}` : ""}`
                          : ` · ${t("walkInCustomer")}`}
                      </p>
                    </div>
                    <Badge tone={overtime ? "warning" : "brand"}>
                      {overtime ? t("overtime") : t("busy")}
                    </Badge>
                  </div>

                  {bookingNotice && (
                    <BookingNoticeLine notice={bookingNotice} />
                  )}

                  <div className="rounded-xl bg-muted-surface/60 px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="font-mono text-2xl font-bold tabular-nums text-foreground"
                        data-testid="rental-timer"
                      >
                        {nowMs === null ? "--:--:--" : formatClock(elapsed)}
                      </span>
                      {plannedMs !== null && nowMs !== null && (
                        <span
                          className={cn(
                            "text-xs font-medium",
                            overtime ? "text-error" : "text-muted",
                          )}
                        >
                          {overtime
                            ? t("overtimeBy", {
                                clock: formatClock(
                                  Math.max(0, nowMs - plannedMs),
                                ),
                              })
                            : t("plannedUntil", {
                                time: formatTime(active.plannedEndAt!),
                              })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="md"
                      className="col-span-2"
                      loading={busyKey === `stop-pay:${active.id}`}
                      disabled={anyBusy}
                      onClick={() => handleStop(active, true)}
                    >
                      <Wallet className="size-4" />
                      {t("stopAndPay")}
                    </Button>
                    <Button
                      size="md"
                      variant="outline"
                      loading={busyKey === `stop-only:${active.id}`}
                      disabled={anyBusy}
                      onClick={() => handleStop(active, false)}
                    >
                      <Square className="size-3.5" />
                      {t("stopOnly")}
                    </Button>
                    <Button
                      size="md"
                      variant="outline"
                      disabled={anyBusy}
                      onClick={() => setExtendSession(active)}
                    >
                      <TimerReset className="size-3.5" />
                      {t("extend")}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={anyBusy}
                    onClick={() => handleCancel(active)}
                  >
                    <XCircle className="size-3.5" />
                    {t("cancelSession")}
                  </Button>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {board.unsettledSessions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <AlarmClock className="size-4 text-muted" />
            {t("unsettledTitle")}
            <Badge tone="warning">{awaitingCount}</Badge>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {board.unsettledSessions.map((s) => (
              <Card key={s.id} className="flex flex-col gap-3 ring-warning">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Gamepad2 className="size-4 shrink-0 text-muted" />
                      <p className="truncate text-base font-semibold text-foreground">
                        {s.resourceName}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {s.customerName || s.customerPhone
                        ? `${s.customerName ?? ""}${s.customerPhone ? ` ${s.customerPhone}` : ""}`
                        : t("walkInCustomer")}
                    </p>
                  </div>
                  <Badge tone="warning">{t("awaitingPayment")}</Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted-surface/60 px-3 py-2">
                  <div>
                    <p className="text-xs text-muted">
                      {t("durationLabel", {
                        minutes: s.durationMinutes ?? 0,
                      })}
                    </p>
                    <p className="text-2xl font-bold tabular-nums text-foreground">
                      ฿{satangToBaht(s.chargeSatang ?? 0)}
                    </p>
                  </div>
                  <Button
                    size="lg"
                    disabled={anyBusy}
                    onClick={() => setSettleTarget(sessionToTarget(s))}
                  >
                    <CheckCircle2 className="size-4" />
                    {t("settle")}
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={anyBusy}
                  onClick={() => handleCancel(s)}
                >
                  <XCircle className="size-3.5" />
                  {t("cancelSession")}
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      <StartSessionModal
        key={startResource ? startResource.id : "start-closed"}
        resource={startResource}
        collapsedCustomer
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
        key={settleTarget ? `settle-${settleTarget.sessionId}` : "settle-closed"}
        target={settleTarget}
        hasPromptpay={hasPromptpay}
        onClose={() => setSettleTarget(null)}
        onDone={() => {
          setSettleTarget(null);
          refresh();
        }}
      />
    </div>
  );
}

function Stat({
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
