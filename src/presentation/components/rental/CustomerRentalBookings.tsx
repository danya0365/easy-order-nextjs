"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarClock, Clock, QrCode, XCircle } from "lucide-react";

import type {
  RentalBookingView,
  RentalWaitlistView,
} from "@/src/domain/entities";
import {
  cancelPublicRentalBookingAction,
  cancelPublicRentalWaitlistAction,
  getPublicRentalDepositQrAction,
  reschedulePublicRentalBookingAction,
} from "@/src/presentation/actions/public-rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import { isoToBangkokLocal } from "@/src/presentation/lib/bangkok-time";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { Spinner } from "@/src/presentation/components/ui/Spinner";
import { useToast } from "@/src/presentation/components/ui/Toast";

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

function statusKey(status: RentalBookingView["status"]) {
  switch (status) {
    case "pending":
      return "bookingStatusPending" as const;
    case "booked":
      return "bookingStatusBooked" as const;
    case "seated":
      return "bookingStatusSeated" as const;
    case "cancelled":
      return "bookingStatusCancelled" as const;
    case "rejected":
      return "bookingStatusRejected" as const;
    case "expired":
      return "bookingStatusExpired" as const;
    default:
      return "bookingStatusNoShow" as const;
  }
}

const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
const SELECT_CLASS =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200";

function depositResolutionKey(
  b: RentalBookingView,
): "myBookingDepositRefunded" | "myBookingDepositForfeited" | null {
  if (b.depositResolution === "refunded") {
    return "myBookingDepositRefunded";
  }
  if (b.depositResolution === "forfeited") {
    return "myBookingDepositForfeited";
  }
  return null;
}

interface DepositQrState {
  bookingId: string;
  dataUrl?: string;
  amount?: number;
  error?: string;
  loading: boolean;
}

export function CustomerRentalBookings({
  slug,
  upcoming,
  history,
  waitlist,
  canCancelIds,
}: {
  slug: string;
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
  waitlist: RentalWaitlistView[];
  canCancelIds: string[];
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [qr, setQr] = useState<DepositQrState | null>(null);
  const [reschedule, setReschedule] = useState<{
    id: string;
    date: string;
    time: string;
    durationMinutes: number;
  } | null>(null);
  const cancellable = new Set(canCancelIds);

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
      const res = await reschedulePublicRentalBookingAction({
        slug,
        bookingId: reschedule.id,
        date: reschedule.date,
        time: reschedule.time,
        durationMinutes: reschedule.durationMinutes,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("myBookingRescheduledToast"));
      setReschedule(null);
      router.refresh();
    });
  }

  function handleCancel(b: RentalBookingView) {
    if (!window.confirm(t("myBookingCancelConfirm"))) return;
    start(async () => {
      const res = await cancelPublicRentalBookingAction({
        slug,
        bookingId: b.id,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("myBookingCancelledToast"));
      router.refresh();
    });
  }

  function handleCancelWaitlist(w: RentalWaitlistView) {
    if (!window.confirm(t("waitlistMyCancelConfirm"))) return;
    start(async () => {
      const res = await cancelPublicRentalWaitlistAction({
        slug,
        waitlistId: w.id,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(t("waitlistMyCancelledToast"));
      router.refresh();
    });
  }

  function handleShowQr(b: RentalBookingView) {
    if (qr?.bookingId === b.id) {
      setQr(null);
      return;
    }
    setQr({ bookingId: b.id, loading: true });
    start(async () => {
      const res = await getPublicRentalDepositQrAction({
        slug,
        bookingId: b.id,
      });
      if (res.error || !res.qrDataUrl) {
        setQr({
          bookingId: b.id,
          loading: false,
          error: res.error ?? t("depositQrFailed"),
        });
        return;
      }
      setQr({
        bookingId: b.id,
        loading: false,
        dataUrl: res.qrDataUrl,
        amount: res.depositSatang,
      });
    });
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <CalendarClock className="size-4 text-muted" />
        {t("myBookingsTitle")}
      </h2>

      {upcoming.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted">
            {t("myBookingsUpcoming")}
          </p>
          {upcoming.map((b) => {
            const awaitingApproval =
              b.status === "pending" &&
              b.approvalRequired &&
              !b.confirmedAt;
            const unpaidDeposit =
              b.status === "pending" && b.depositStatus === "unpaid";
            return (
              <div
                key={b.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">
                      {b.resourceName}
                    </p>
                    <p className="mt-0.5 text-sm text-muted">
                      {formatDateTime(b.startsAt)} – {formatTime(b.endsAt)} ·{" "}
                      {t("bookingDurationOption", {
                        minutes: b.durationMinutes,
                      })}
                    </p>
                  </div>
                  <Badge tone={statusTone(b.status)}>
                    {t(statusKey(b.status))}
                  </Badge>
                </div>

                {awaitingApproval && (
                  <p className="text-xs text-warning">
                    {t("myBookingAwaitingApproval")}
                  </p>
                )}

                {b.depositSatang > 0 && (
                  <div className="flex flex-col gap-1 text-xs">
                    <p
                      className={
                        b.depositStatus === "paid"
                          ? "text-success"
                          : "text-warning"
                      }
                    >
                      {b.depositStatus === "paid"
                        ? t("myBookingDepositPaid")
                        : t("myBookingDepositUnpaid")}{" "}
                      · ฿{satangToBaht(b.depositSatang)}
                    </p>
                    {unpaidDeposit && b.paymentDueAt && (
                      <p className="flex items-center gap-1 text-muted">
                        <Clock className="size-3" />
                        {t("myBookingDepositDue", {
                          amount: satangToBaht(b.depositSatang),
                          time: formatDateTime(b.paymentDueAt),
                        })}
                      </p>
                    )}
                  </div>
                )}

                {unpaidDeposit && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => handleShowQr(b)}
                    className="self-start"
                  >
                    <QrCode className="size-3.5" />
                    {t("myBookingDepositQr")}
                  </Button>
                )}

                {depositResolutionKey(b) && (
                  <p
                    className={
                      b.depositResolution === "refunded"
                        ? "text-xs text-success"
                        : "text-xs text-danger"
                    }
                  >
                    {t(depositResolutionKey(b)!, {
                      amount: satangToBaht(b.depositSatang),
                    })}
                  </p>
                )}

                {qr?.bookingId === b.id && (
                  <div className="flex flex-col items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 p-3 text-center">
                    {qr.loading && (
                      <p className="flex items-center gap-1.5 text-xs text-muted">
                        <Spinner className="size-3.5" />
                        {t("depositQrLoading")}
                      </p>
                    )}
                    {qr.error && (
                      <p className="text-xs text-danger">{qr.error}</p>
                    )}
                    {qr.dataUrl && (
                      <>
                        <p className="text-sm font-semibold text-foreground">
                          {t("depositQrTitle", {
                            amount: satangToBaht(qr.amount ?? b.depositSatang),
                          })}
                        </p>
                        {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR from server */}
                        <img
                          src={qr.dataUrl}
                          alt={t("depositQrTitle", {
                            amount: satangToBaht(qr.amount ?? b.depositSatang),
                          })}
                          className="size-44 rounded-lg bg-card p-1"
                        />
                        <p className="text-xs text-muted">
                          {t("depositQrHint")}
                        </p>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setQr(null)}
                    >
                      {t("depositQrClose")}
                    </Button>
                  </div>
                )}

                {cancellable.has(b.id) && (
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleOpenReschedule(b)}
                    >
                      <CalendarClock className="size-3.5" />
                      {t("myBookingReschedule")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => handleCancel(b)}
                    >
                      <XCircle className="size-3.5" />
                      {t("myBookingCancel")}
                    </Button>
                  </div>
                )}

                {reschedule?.id === b.id && (
                  <form
                    onSubmit={handleReschedule}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted-surface p-3"
                  >
                    <FormField
                      label={t("bookingRescheduleDate")}
                      htmlFor={`myRescheduleDate-${b.id}`}
                    >
                      <Input
                        id={`myRescheduleDate-${b.id}`}
                        type="date"
                        value={reschedule.date}
                        onChange={(e) =>
                          setReschedule({ ...reschedule, date: e.target.value })
                        }
                        required
                      />
                    </FormField>
                    <FormField
                      label={t("bookingRescheduleTime")}
                      htmlFor={`myRescheduleTime-${b.id}`}
                    >
                      <Input
                        id={`myRescheduleTime-${b.id}`}
                        type="time"
                        value={reschedule.time}
                        onChange={(e) =>
                          setReschedule({ ...reschedule, time: e.target.value })
                        }
                        required
                      />
                    </FormField>
                    <FormField
                      label={t("bookingDuration")}
                      htmlFor={`myRescheduleDuration-${b.id}`}
                    >
                      <select
                        id={`myRescheduleDuration-${b.id}`}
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
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" type="submit" loading={pending}>
                        {t("myBookingRescheduleSubmit")}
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
              </div>
            );
          })}
        </div>
      )}

      {waitlist.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted">
            {t("waitlistMyTitle")}
          </p>
          {waitlist.map((w) => (
            <div
              key={w.id}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {w.resourceName}
                  </p>
                  <p className="mt-0.5 text-sm text-muted">
                    {formatDateTime(w.startsAt)} – {formatTime(w.endsAt)}
                  </p>
                </div>
                <Badge tone={w.status === "notified" ? "brand" : "warning"}>
                  {w.status === "notified"
                    ? t("waitlistStatusNotified")
                    : t("waitlistStatusWaiting")}
                </Badge>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => handleCancelWaitlist(w)}
                className="self-start"
              >
                <XCircle className="size-3.5" />
                {t("waitlistMyCancel")}
              </Button>
            </div>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted">
            {t("myBookingsHistory")}
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {history.map((b) => (
              <li
                key={b.id}
                className="flex items-start justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {b.resourceName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateTime(b.startsAt)} – {formatTime(b.endsAt)}
                  </p>
                  {depositResolutionKey(b) && (
                    <p
                      className={
                        b.depositResolution === "refunded"
                          ? "mt-0.5 text-xs text-success"
                          : "mt-0.5 text-xs text-danger"
                      }
                    >
                      {t(depositResolutionKey(b)!, {
                        amount: satangToBaht(b.depositSatang),
                      })}
                    </p>
                  )}
                </div>
                <Badge tone={statusTone(b.status)}>
                  {t(statusKey(b.status))}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
