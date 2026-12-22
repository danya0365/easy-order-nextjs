"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  RotateCcw,
  UserX,
  Wallet,
  XCircle,
} from "lucide-react";

import type {
  RentalBookingView,
  RentalResource,
  RentalWaitlistView,
} from "@/src/domain/entities";
import {
  cancelRentalBookingAction,
  cancelRentalWaitlistAction,
  checkInRentalBookingAction,
  confirmRentalBookingAction,
  convertRentalWaitlistAction,
  createRentalBookingAction,
  markRentalBookingDepositPaidAction,
  notifyRentalWaitlistAction,
  rejectRentalBookingAction,
  rescheduleRentalBookingAction,
  resolveRentalBookingDepositAction,
} from "@/src/presentation/actions/rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
const SELECT_CLASS =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200";

type WaitlistEntry = RentalWaitlistView & { slotFree: boolean };

function statusTone(status: RentalBookingView["status"]) {
  switch (status) {
    case "booked":
      return "brand" as const;
    case "seated":
      return "success" as const;
    case "pending":
      return "warning" as const;
    case "no_show":
      return "warning" as const;
    default:
      return "neutral" as const;
  }
}

export function RentalBookingsManager({
  upcoming,
  history,
  waitlist,
  resources,
  noShowCounts,
  today,
}: {
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
  waitlist: WaitlistEntry[];
  resources: RentalResource[];
  noShowCounts: Record<string, number>;
  today: string;
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();

  const [resourceId, setResourceId] = useState(resources[0]?.id ?? "");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("10:00");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [reschedule, setReschedule] = useState<{
    id: string;
    date: string;
    time: string;
    durationMinutes: number;
  } | null>(null);

  function statusLabel(status: RentalBookingView["status"]): string {
    switch (status) {
      case "pending":
        return t("bookingStatusPending");
      case "booked":
        return t("bookingStatusBooked");
      case "seated":
        return t("bookingStatusSeated");
      case "cancelled":
        return t("bookingStatusCancelled");
      case "rejected":
        return t("bookingStatusRejected");
      case "expired":
        return t("bookingStatusExpired");
      default:
        return t("bookingStatusNoShow");
    }
  }

  function depositResolutionLabel(b: RentalBookingView): string | null {
    if (b.depositResolution === "refunded") {
      return t("depositRefunded", { amount: satangToBaht(b.depositSatang) });
    }
    if (b.depositResolution === "forfeited") {
      return t("depositForfeited", { amount: satangToBaht(b.depositSatang) });
    }
    return null;
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createRentalBookingAction({
        resourceId,
        date,
        time,
        durationMinutes,
        customerName,
        customerPhone,
        note: note || null,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("bookingCreatedToast"));
      setCustomerName("");
      setCustomerPhone("");
      setNote("");
      router.refresh();
    });
  }

  function handleCheckIn(b: RentalBookingView) {
    if (!window.confirm(t("bookingCheckInConfirm"))) return;
    start(async () => {
      const res = await checkInRentalBookingAction(b.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("bookingCheckedInToast"));
        router.refresh();
      }
    });
  }

  function handleCancel(b: RentalBookingView, noShow: boolean) {
    if (!window.confirm(noShow ? t("bookingNoShowConfirm") : t("bookingCancelConfirm"))) {
      return;
    }
    start(async () => {
      const res = await cancelRentalBookingAction(b.id, { noShow });
      if (res.error) toast.error(res.error);
      else {
        toast.success(noShow ? t("bookingNoShowToast") : t("bookingCancelledToast"));
        router.refresh();
      }
    });
  }

  function handleConfirm(b: RentalBookingView) {
    if (!window.confirm(t("bookingConfirmConfirm"))) return;
    start(async () => {
      const res = await confirmRentalBookingAction(b.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("bookingConfirmedToast"));
        router.refresh();
      }
    });
  }

  function handleReject(b: RentalBookingView) {
    if (!window.confirm(t("bookingRejectConfirm"))) return;
    start(async () => {
      const res = await rejectRentalBookingAction(b.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("bookingRejectedToast"));
        router.refresh();
      }
    });
  }

  function handleDepositPaid(b: RentalBookingView) {
    if (!window.confirm(t("depositConfirmPaid") + "?")) return;
    start(async () => {
      const res = await markRentalBookingDepositPaidAction(b.id, {
        method: "promptpay_qr",
      });
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("depositConfirmPaidToast"));
        router.refresh();
      }
    });
  }

  function handleOpenReschedule(b: RentalBookingView) {
    const local = isoToBangkokLocal(b.startsAt);
    setReschedule({
      id: b.id,
      date: local.slice(0, 10),
      time: local.slice(11, 16),
      durationMinutes: b.durationMinutes,
    });
  }

  function handleReschedule(e: FormEvent) {
    e.preventDefault();
    if (!reschedule) return;
    start(async () => {
      const res = await rescheduleRentalBookingAction({
        bookingId: reschedule.id,
        date: reschedule.date,
        time: reschedule.time,
        durationMinutes: reschedule.durationMinutes,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("bookingRescheduledToast"));
      setReschedule(null);
      router.refresh();
    });
  }

  function handleResolveDeposit(
    b: RentalBookingView,
    resolution: "refunded" | "forfeited",
  ) {
    if (!window.confirm(t("depositResolveConfirm"))) return;
    start(async () => {
      const res = await resolveRentalBookingDepositAction(b.id, resolution);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("depositResolvedToast"));
        router.refresh();
      }
    });
  }

  function handleNotifyWaitlist(w: WaitlistEntry) {
    if (!window.confirm(t("waitlistNotifyConfirm"))) return;
    start(async () => {
      const res = await notifyRentalWaitlistAction(w.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("waitlistNotifiedToast"));
        router.refresh();
      }
    });
  }

  function handleConvertWaitlist(w: WaitlistEntry) {
    if (!window.confirm(t("waitlistConvertConfirm"))) return;
    start(async () => {
      const res = await convertRentalWaitlistAction(w.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("waitlistConvertedToast"));
        router.refresh();
      }
    });
  }

  function handleCancelWaitlist(w: WaitlistEntry) {
    if (!window.confirm(t("waitlistCancelConfirm"))) return;
    start(async () => {
      const res = await cancelRentalWaitlistAction(w.id);
      if (res.error) toast.error(res.error);
      else {
        toast.success(t("waitlistCancelledToast"));
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <CalendarPlus className="size-4 text-muted" />
          {t("bookingNewTitle")}
        </h2>
        {resources.length === 0 ? (
          <p className="text-sm text-muted">{t("emptyResources")}</p>
        ) : (
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t("bookingResource")} htmlFor="bookingResource">
              <select
                id="bookingResource"
                value={resourceId}
                onChange={(e) => setResourceId(e.target.value)}
                className={SELECT_CLASS}
                required
              >
                {resources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · ฿{satangToBaht(r.hourlyRateSatang)}
                    {t("perHour")}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("bookingDuration")} htmlFor="bookingDuration">
              <select
                id="bookingDuration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className={SELECT_CLASS}
              >
                {DURATIONS.map((m) => (
                  <option key={m} value={m}>
                    {t("bookingDurationOption", { minutes: m })}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t("bookingDate")} htmlFor="bookingDate">
              <Input
                id="bookingDate"
                type="date"
                value={date}
                min={today}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t("bookingTime")} htmlFor="bookingTime">
              <Input
                id="bookingTime"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t("bookingName")} htmlFor="bookingName">
              <Input
                id="bookingName"
                value={customerName}
                maxLength={80}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t("bookingPhone")} htmlFor="bookingPhone">
              <Input
                id="bookingPhone"
                type="tel"
                value={customerPhone}
                maxLength={30}
                onChange={(e) => setCustomerPhone(e.target.value)}
                required
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label={t("bookingNote")} htmlFor="bookingNote">
                <Input
                  id="bookingNote"
                  value={note}
                  maxLength={300}
                  onChange={(e) => setNote(e.target.value)}
                />
              </FormField>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" loading={pending} disabled={!resourceId}>
                {pending ? t("bookingSubmitting") : t("bookingSubmit")}
              </Button>
            </div>
          </form>
        )}
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("bookingUpcomingTitle")}
        </h2>
        {upcoming.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">
              {t("bookingEmptyUpcoming")}
            </p>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {upcoming.map((b) => (
              <Card key={b.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-foreground">
                      {b.resourceName}
                    </p>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatDateTime(b.startsAt)} – {formatTime(b.endsAt)} ·{" "}
                      {t("bookingDurationOption", { minutes: b.durationMinutes })}
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                      {b.customerName} ·{" "}
                      <span className="text-muted">
                        {t("bookingPhoneLabel", { phone: b.customerPhone })}
                      </span>
                      {(noShowCounts[b.customerPhone] ?? 0) > 0 && (
                        <span className="ml-1.5 text-xs font-medium text-warning">
                          {t("customerNoShowCount", {
                            count: noShowCounts[b.customerPhone],
                          })}
                        </span>
                      )}
                    </p>
                    {b.note && (
                      <p className="mt-1 text-xs text-muted">{b.note}</p>
                    )}
                    {b.rescheduleCount > 0 && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                        <RotateCcw className="size-3" />
                        {t("bookingRescheduleCount", {
                          count: b.rescheduleCount,
                        })}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {b.status === "pending" &&
                        b.approvalRequired &&
                        !b.confirmedAt && (
                          <Badge tone="warning">{t("bookingPendingHint")}</Badge>
                        )}
                      {b.depositSatang > 0 && (
                        <Badge
                          tone={
                            b.depositStatus === "paid" ? "success" : "warning"
                          }
                        >
                          {b.depositStatus === "paid"
                            ? t("depositPaid", {
                                amount: satangToBaht(b.depositSatang),
                              })
                            : t("depositUnpaid", {
                                amount: satangToBaht(b.depositSatang),
                              })}
                        </Badge>
                      )}
                      {b.status === "pending" &&
                        b.depositStatus === "unpaid" &&
                        b.paymentDueAt && (
                          <span className="flex items-center gap-1 text-muted">
                            <Clock className="size-3" />
                            {t("depositDueLabel", {
                              time: formatDateTime(b.paymentDueAt),
                            })}
                          </span>
                        )}
                      {depositResolutionLabel(b) && (
                        <Badge
                          tone={
                            b.depositResolution === "refunded"
                              ? "success"
                              : "danger"
                          }
                        >
                          {depositResolutionLabel(b)}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Badge tone={statusTone(b.status)}>
                    {statusLabel(b.status)}
                  </Badge>
                </div>

                {b.status === "pending" && (
                  <div className="flex flex-wrap gap-1.5">
                    {b.approvalRequired && !b.confirmedAt && (
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() => handleConfirm(b)}
                      >
                        <CheckCircle2 className="size-3.5" />
                        {t("bookingConfirm")}
                      </Button>
                    )}
                    {b.depositStatus === "unpaid" && (
                      <Button
                        size="sm"
                        disabled={pending}
                        onClick={() => handleDepositPaid(b)}
                      >
                        <Wallet className="size-3.5" />
                        {t("depositConfirmPaid")}
                      </Button>
                    )}
                    {b.approvalRequired && !b.confirmedAt && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => handleReject(b)}
                      >
                        <XCircle className="size-3.5" />
                        {t("bookingReject")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleOpenReschedule(b)}
                    >
                      <CalendarClock className="size-3.5" />
                      {t("bookingReschedule")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => handleCancel(b, false)}
                    >
                      <XCircle className="size-3.5" />
                      {t("bookingCancel")}
                    </Button>
                  </div>
                )}

                {b.status === "booked" && (
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      disabled={pending}
                      onClick={() => handleCheckIn(b)}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {t("bookingCheckIn")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleOpenReschedule(b)}
                    >
                      <CalendarClock className="size-3.5" />
                      {t("bookingReschedule")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleCancel(b, false)}
                    >
                      <XCircle className="size-3.5" />
                      {t("bookingCancel")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => handleCancel(b, true)}
                    >
                      <UserX className="size-3.5" />
                      {t("bookingNoShow")}
                    </Button>
                  </div>
                )}

                {reschedule?.id === b.id && (
                  <form
                    onSubmit={handleReschedule}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted-surface p-3 sm:grid-cols-3"
                  >
                    <FormField
                      label={t("bookingRescheduleDate")}
                      htmlFor={`rescheduleDate-${b.id}`}
                    >
                      <Input
                        id={`rescheduleDate-${b.id}`}
                        type="date"
                        value={reschedule.date}
                        min={today}
                        onChange={(e) =>
                          setReschedule({
                            ...reschedule,
                            date: e.target.value,
                          })
                        }
                        required
                      />
                    </FormField>
                    <FormField
                      label={t("bookingRescheduleTime")}
                      htmlFor={`rescheduleTime-${b.id}`}
                    >
                      <Input
                        id={`rescheduleTime-${b.id}`}
                        type="time"
                        value={reschedule.time}
                        onChange={(e) =>
                          setReschedule({
                            ...reschedule,
                            time: e.target.value,
                          })
                        }
                        required
                      />
                    </FormField>
                    <FormField
                      label={t("bookingDuration")}
                      htmlFor={`rescheduleDuration-${b.id}`}
                    >
                      <select
                        id={`rescheduleDuration-${b.id}`}
                        value={reschedule.durationMinutes}
                        onChange={(e) =>
                          setReschedule({
                            ...reschedule,
                            durationMinutes: Number(e.target.value),
                          })
                        }
                        className={SELECT_CLASS}
                      >
                        {DURATIONS.map((m) => (
                          <option key={m} value={m}>
                            {t("bookingDurationOption", { minutes: m })}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <div className="flex flex-wrap gap-1.5 sm:col-span-3">
                      <Button size="sm" type="submit" loading={pending}>
                        {t("bookingRescheduleSubmit")}
                      </Button>
                      <Button
                        size="sm"
                        type="button"
                        variant="ghost"
                        onClick={() => setReschedule(null)}
                      >
                        {t("bookingRescheduleClose")}
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            {t("waitlistTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-muted">{t("waitlistSubtitle")}</p>
        </div>
        {waitlist.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">
              {t("waitlistEmpty")}
            </p>
          </Card>
        ) : (
          <div className="flex flex-col gap-3">
            {waitlist.map((w) => (
              <Card key={w.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-foreground">
                      {w.resourceName}
                    </p>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatDateTime(w.startsAt)} – {formatTime(w.endsAt)} ·{" "}
                      {t("bookingDurationOption", {
                        minutes: w.durationMinutes,
                      })}
                    </p>
                    <p className="mt-1 text-sm text-foreground">
                      {w.customerName} ·{" "}
                      <span className="text-muted">
                        {t("bookingPhoneLabel", { phone: w.customerPhone })}
                      </span>
                    </p>
                    {w.note && (
                      <p className="mt-1 text-xs text-muted">{w.note}</p>
                    )}
                    <p
                      className={
                        w.slotFree
                          ? "mt-1.5 text-xs font-medium text-success"
                          : "mt-1.5 text-xs text-muted"
                      }
                    >
                      {w.slotFree
                        ? t("waitlistSlotFree")
                        : t("waitlistSlotStillBusy")}
                    </p>
                  </div>
                  <Badge tone={w.status === "notified" ? "brand" : "warning"}>
                    {w.status === "notified"
                      ? t("waitlistStatusNotified")
                      : t("waitlistStatusWaiting")}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {w.status === "waiting" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleNotifyWaitlist(w)}
                    >
                      <BellRing className="size-3.5" />
                      {t("waitlistNotify")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    disabled={pending || !w.slotFree}
                    onClick={() => handleConvertWaitlist(w)}
                  >
                    <CalendarPlus className="size-3.5" />
                    {t("waitlistConvert")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => handleCancelWaitlist(w)}
                  >
                    <XCircle className="size-3.5" />
                    {t("waitlistCancel")}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("bookingHistoryTitle")}
        </h2>
        {history.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">
              {t("bookingEmptyHistory")}
            </p>
          </Card>
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("bookingResourceCol")}</th>
                  <th className="px-4 py-2 font-medium">{t("bookingWhenCol")}</th>
                  <th className="px-4 py-2 font-medium">{t("bookingCustomerCol")}</th>
                  <th className="px-4 py-2 font-medium">{t("bookingStatusCol")}</th>
                  <th className="px-4 py-2 font-medium">{t("bookingActionsCol")}</th>
                </tr>
              </thead>
              <tbody>
                {history.map((b) => (
                  <tr key={b.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2 text-foreground">{b.resourceName}</td>
                    <td className="px-4 py-2 text-muted">
                      {formatDateTime(b.startsAt)} – {formatTime(b.endsAt)}
                    </td>
                    <td className="px-4 py-2 text-foreground">
                      {b.customerName}{" "}
                      <span className="text-muted">· {b.customerPhone}</span>
                      {(noShowCounts[b.customerPhone] ?? 0) > 0 && (
                        <span className="ml-1.5 text-xs font-medium text-warning">
                          {t("customerNoShowCount", {
                            count: noShowCounts[b.customerPhone],
                          })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={statusTone(b.status)}>
                          {statusLabel(b.status)}
                        </Badge>
                        {depositResolutionLabel(b) && (
                          <Badge
                            tone={
                              b.depositResolution === "refunded"
                                ? "success"
                                : "danger"
                            }
                          >
                            {depositResolutionLabel(b)}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      {b.depositStatus === "paid" &&
                        b.depositResolution !== null && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() =>
                              handleResolveDeposit(
                                b,
                                b.depositResolution === "refunded"
                                  ? "forfeited"
                                  : "refunded",
                              )
                            }
                          >
                            {b.depositResolution === "refunded"
                              ? t("depositForfeit")
                              : t("depositRefund")}
                          </Button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </section>
    </div>
  );
}
