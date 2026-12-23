"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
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
  extendRentalSessionAction,
  settleRentalSessionAction,
  startRentalSessionAction,
  stopRentalSessionAction,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { Input } from "@/src/presentation/components/ui/Input";
import { Modal } from "@/src/presentation/components/ui/Modal";
import { useToast } from "@/src/presentation/components/ui/Toast";

export interface RentalBoardData {
  resources: RentalResource[];
  activeSessions: RentalSessionView[];
  unsettledSessions: RentalSessionView[];
  recentSessions: RentalSessionView[];
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${h}:${pad(m)}:${pad(s)}`;
}

function toLocalDateTimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("machinesTitle")}
        </h2>
        {visibleResources.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">
              {t("emptyResources")}
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleResources.map((r) => {
              const active = activeByResource.get(r.id);
              if (!active) {
                return (
                  <Card key={r.id} className="flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Gamepad2 className="size-4 text-muted" />
                          <p className="truncate text-base font-semibold text-foreground">
                            {r.name}
                          </p>
                        </div>
                        <p className="mt-0.5 text-sm text-muted">
                          ฿{satangToBaht(r.hourlyRateSatang)}
                          {t("perHour")} · {t("minimumShort", {
                            minutes: r.minimumMinutes,
                          })}
                        </p>
                      </div>
                      <Badge tone="success">{t("free")}</Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => setStartResourceId(r.id)}
                      >
                        <Play className="size-3.5" />
                        {t("startSession")}
                      </Button>
                    </div>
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
                  className="flex flex-col gap-3 ring-brand-300"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Gamepad2 className="size-4 text-muted" />
                        <p className="truncate text-base font-semibold text-foreground">
                          {active.resourceName}
                        </p>
                      </div>
                      <p className="mt-0.5 text-sm text-muted">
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

                  <div className="flex items-center gap-2 rounded-xl bg-muted-surface/60 px-3 py-2">
                    <Clock className="size-4 text-muted" />
                    <span
                      className="font-mono text-lg font-semibold text-foreground"
                      data-testid="rental-timer"
                    >
                      {nowMs === null ? "--:--:--" : formatClock(elapsed)}
                    </span>
                    {plannedMs !== null && (
                      <span
                        className={`ml-auto text-xs ${overtime ? "text-red-600" : "text-muted"}`}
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

      {board.unsettledSessions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <AlarmClock className="size-4 text-muted" />
            {t("unsettledTitle")}
          </h2>
          <div className="flex flex-col gap-3">
            {board.unsettledSessions.map((s) => (
              <Card key={s.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-semibold text-foreground">
                        {s.resourceName}
                      </p>
                      <Badge tone="warning">{t("awaitingPayment")}</Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatDateTime(s.startedAt)} –{" "}
                      {s.endedAt ? formatTime(s.endedAt) : "—"}
                      {s.customerName ? ` · ${s.customerName}` : ""}
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                      {t("durationLabel", { minutes: s.durationMinutes ?? 0 })}{" "}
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

      {board.recentSessions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-foreground">
            {t("recentTitle")}
          </h2>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("recentMachine")}</th>
                  <th className="px-4 py-2 font-medium">{t("recentStarted")}</th>
                  <th className="px-4 py-2 font-medium">{t("recentStatus")}</th>
                  <th className="px-4 py-2 text-right font-medium">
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
                    <td className="px-4 py-2 text-foreground">
                      {s.resourceName}
                      {s.customerName ? (
                        <span className="text-muted"> · {s.customerName}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 text-muted">
                      {formatDateTime(s.startedAt)}
                    </td>
                    <td className="px-4 py-2">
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
                    <td className="px-4 py-2 text-right text-foreground">
                      {s.chargeSatang !== null
                        ? `฿${satangToBaht(s.chargeSatang)}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      )}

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
        session={settleSession}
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

function StartSessionModal({
  resource,
  onClose,
  onDone,
}: {
  resource: RentalResource | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [hours, setHours] = useState("1");

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!resource) return;
    const form = new FormData(e.currentTarget);
    const plannedHours = Number(hours);
    const plannedEndAt =
      Number.isFinite(plannedHours) && plannedHours > 0
        ? new Date(Date.now() + plannedHours * 3_600_000).toISOString()
        : null;
    start(async () => {
      const res = await startRentalSessionAction({
        resourceId: resource.id,
        customerName: String(form.get("customerName") ?? "").trim() || null,
        customerPhone: String(form.get("customerPhone") ?? "").trim() || null,
        plannedEndAt,
        note: String(form.get("note") ?? "").trim() || null,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("startedToast"));
        onDone();
      }
    });
  }

  return (
    <Modal open={!!resource} onClose={onClose} title={t("startTitle")}>
      {resource && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("startMachine", { name: resource.name })}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">
              {t("customerName")}
            </span>
            <Input name="customerName" maxLength={80} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">
              {t("customerPhone")}
            </span>
            <Input
              name="customerPhone"
              type="tel"
              inputMode="tel"
              maxLength={20}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">
              {t("plannedHours")}
            </span>
            <Input
              name="plannedHours"
              type="number"
              inputMode="decimal"
              min={0}
              max={24}
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">{t("note")}</span>
            <Input name="note" maxLength={300} />
          </label>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("startSession")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ExtendSessionModal({
  session,
  onClose,
  onDone,
}: {
  session: RentalSessionView | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(() => {
    if (!session) return "";
    const base = session.plannedEndAt
      ? Math.max(Date.parse(session.plannedEndAt), Date.now())
      : Date.now();
    return toLocalDateTimeValue(new Date(base + 60 * 60_000));
  });

  function submit(targetIso: string) {
    if (!session) return;
    start(async () => {
      const res = await extendRentalSessionAction({
        sessionId: session.id,
        plannedEndAt: targetIso,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("extendedToast"));
        onDone();
      }
    });
  }

  function submitForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ms = Date.parse(value);
    if (!Number.isFinite(ms)) {
      toast.error(t("errors.invalid_input"));
      return;
    }
    submit(new Date(ms).toISOString());
  }

  function quickAdd(minutes: number) {
    if (!session) return;
    const base = session.plannedEndAt
      ? Math.max(Date.parse(session.plannedEndAt), Date.now())
      : Date.now();
    submit(new Date(base + minutes * 60_000).toISOString());
  }

  return (
    <Modal open={!!session} onClose={onClose} title={t("extendTitle")}>
      {session && (
        <form onSubmit={submitForm} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("extendMachine", { name: session.resourceName })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(30)}
            >
              +30 {t("minutesShort")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(60)}
            >
              +1 {t("hoursShort")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => quickAdd(120)}
            >
              +2 {t("hoursShort")}
            </Button>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-foreground">
              {t("newPlannedEnd")}
            </span>
            <Input
              type="datetime-local"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("extend")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function SettleSessionModal({
  session,
  hasPromptpay,
  onClose,
  onDone,
}: {
  session: RentalSessionView | null;
  hasPromptpay: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<"cash" | "promptpay_qr" | "tab">("cash");

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!session) return;
    start(async () => {
      const res = await settleRentalSessionAction({
        sessionId: session.id,
        paymentMethod: method,
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("settledToast"));
        onDone();
      }
    });
  }

  return (
    <Modal open={!!session} onClose={onClose} title={t("settleTitle")}>
      {session && (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {t("settleMachine", { name: session.resourceName })}
          </p>
          <div className="rounded-xl bg-muted-surface/60 px-3 py-2 text-sm text-foreground">
            {t("durationLabel", { minutes: session.durationMinutes ?? 0 })}
            <div className="mt-1 text-lg font-semibold">
              ฿{satangToBaht(session.chargeSatang ?? 0)}
            </div>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="paymentMethod"
                value="cash"
                checked={method === "cash"}
                onChange={() => setMethod("cash")}
                className="size-4 accent-brand-500"
              />
              {t("paymentCash")}
            </label>
            {hasPromptpay && (
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  name="paymentMethod"
                  value="promptpay_qr"
                  checked={method === "promptpay_qr"}
                  onChange={() => setMethod("promptpay_qr")}
                  className="size-4 accent-brand-500"
                />
                {t("paymentPromptPay")}
              </label>
            )}
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="paymentMethod"
                value="tab"
                checked={method === "tab"}
                onChange={() => setMethod("tab")}
                disabled={!session.customerId}
                className="size-4 accent-brand-500"
              />
              {t("paymentTab")}
            </label>
            {!session.customerId && (
              <p className="text-xs text-muted">{t("paymentTabNeedsCustomer")}</p>
            )}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" loading={pending}>
              {t("confirmPayment")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
