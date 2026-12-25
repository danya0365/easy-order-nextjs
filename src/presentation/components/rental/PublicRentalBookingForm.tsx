"use client";

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Gamepad2,
  QrCode,
} from "lucide-react";

import {
  createPublicRentalBookingAction,
  joinPublicRentalWaitlistAction,
} from "@/src/presentation/actions/public-rental-actions";
import {
  createKioskRentalBookingAction,
  joinKioskRentalWaitlistAction,
} from "@/src/presentation/actions/kiosk-rental-actions";
import { RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES } from "@/src/domain/services/rental-booking";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate, formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import {
  estimateRentalChargeSatang,
  findFirstFreeSlot,
  formatPublicRentalDate,
  isSlotFreeForResource,
  PUBLIC_SLOT_TIMES,
  publicSlotWindow,
  type PublicRentalDay,
} from "@/src/presentation/lib/rental-public";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { Spinner } from "@/src/presentation/components/ui/Spinner";
import { useToast } from "@/src/presentation/components/ui/Toast";
import { cn } from "@/src/presentation/components/ui/cn";

const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
const SELECT_CLASS =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200";

type BookingStep = 1 | 2 | 3;
const TOTAL_STEPS = 3;

interface BookingSuccess {
  id: string;
  resourceName: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: "pending" | "booked" | "seated" | "cancelled" | "rejected" | "expired" | "no_show";
  approvalRequired: boolean;
  depositSatang: number;
  depositStatus: "none" | "unpaid" | "paid";
  paymentDueAt: string | null;
  qrDataUrl?: string;
  memberLinked?: boolean;
}

interface WaitlistSuccess {
  resourceName: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  memberLinked?: boolean;
}

export function PublicRentalBookingForm({
  slug,
  today,
  maxDate,
  initialDate,
  initialDay,
  nowISO,
  requireApproval,
  depositSatang,
  variant = "public",
}: {
  slug: string;
  today: string;
  maxDate: string;
  initialDate: string;
  initialDay: PublicRentalDay;
  nowISO: string;
  requireApproval: boolean;
  depositSatang: number;
  /**
   * "public" = customer phone at /s/[slug]/rental (slug-scoped actions);
   * "kiosk" = shared shop device under /kiosk/rental (shop comes from the
   * server-validated kiosk session, never from client input).
   */
  variant?: "public" | "kiosk";
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [loadingDay, startLoadingDay] = useTransition();

  const nowMs = Date.parse(nowISO) || 0;
  const [step, setStep] = useState<BookingStep>(1);
  const loadedDateRef = useRef(initialDate);
  const [resourceId, setResourceId] = useState(
    initialDay.resources[0]?.id ?? "",
  );
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [time, setTime] = useState(
    () =>
      findFirstFreeSlot(
        initialDay,
        initialDay.resources[0]?.id ?? "",
        60,
        nowMs,
      ) ?? "",
  );
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [success, setSuccess] = useState<BookingSuccess | null>(null);
  const [waitlistSuccess, setWaitlistSuccess] =
    useState<WaitlistSuccess | null>(null);

  // When the date query changes and the server sends a new day, restart at
  // step 1 and preselect a free slot on the new date.
  useEffect(() => {
    if (loadedDateRef.current === initialDate) return;
    loadedDateRef.current = initialDate;
    setStep(1);
    setTime(
      findFirstFreeSlot(initialDay, resourceId, durationMinutes, nowMs) ?? "",
    );
  }, [initialDate, initialDay, resourceId, durationMinutes, nowMs]);

  const selectedResource =
    initialDay.resources.find((r) => r.id === resourceId) ??
    initialDay.resources[0];
  const selectedWindow =
    selectedResource && time
      ? publicSlotWindow(initialDay.date, time, durationMinutes)
      : null;
  const selectedFree =
    !!selectedResource &&
    !!selectedWindow &&
    isSlotFreeForResource(selectedResource, selectedWindow, nowMs);
  const selectedBusyForWaitlist =
    !!selectedResource &&
    !!selectedWindow &&
    !selectedFree &&
    Date.parse(selectedWindow.startsAt) > nowMs;

  // Slots that haven't started yet for the selected day (30-minute grid).
  const visibleSlots = PUBLIC_SLOT_TIMES.filter((slotTime) => {
    const w = publicSlotWindow(initialDay.date, slotTime, durationMinutes);
    return !!w && Date.parse(w.startsAt) > nowMs;
  });
  const slotOptions = selectedResource
    ? visibleSlots.map((slotTime) => {
        const w = publicSlotWindow(initialDay.date, slotTime, durationMinutes);
        return {
          time: slotTime,
          free: !!w && isSlotFreeForResource(selectedResource, w, nowMs),
        };
      })
    : [];
  const freeCount = slotOptions.filter((s) => s.free).length;
  const canContinueSchedule =
    !!selectedResource &&
    !!selectedWindow &&
    (selectedFree || selectedBusyForWaitlist) &&
    !loadingDay;

  const steps = [
    { id: "schedule", label: t("publicStepSchedule") },
    { id: "review", label: t("publicStepReview") },
    { id: "contact", label: t("publicStepContact") },
  ];

  if (initialDay.resources.length === 0) {
    return (
      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("publicSlotsTitle")}
        </h2>
        <p className="py-4 text-center text-sm text-muted">
          {t("publicNoResources")}
        </p>
      </Card>
    );
  }

  function handleDateChange(next: string) {
    if (!next || next === initialDate) return;
    setSuccess(null);
    setWaitlistSuccess(null);
    setStep(1);
    startLoadingDay(() => {
      const base =
        variant === "kiosk"
          ? "/kiosk/rental"
          : `/s/${encodeURIComponent(slug)}/rental`;
      router.replace(`${base}?date=${encodeURIComponent(next)}`, {
        scroll: false,
      });
    });
  }

  function handleResourceChange(nextId: string) {
    setResourceId(nextId);
    if (!time) {
      setTime(
        findFirstFreeSlot(initialDay, nextId, durationMinutes, nowMs) ?? "",
      );
    }
  }

  function handleBookAnother() {
    setSuccess(null);
    setWaitlistSuccess(null);
    setStep(1);
    setTime(
      findFirstFreeSlot(initialDay, resourceId, durationMinutes, nowMs) ?? "",
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (step !== 3) return;
    if (!selectedResource || !selectedWindow || !time) return;

    if (!selectedFree) {
      if (!selectedBusyForWaitlist) return;
      start(async () => {
        const payload = {
          resourceId: selectedResource.id,
          date: initialDay.date,
          time,
          durationMinutes,
          customerName,
          customerPhone,
          note: note || null,
        };
        const res =
          variant === "kiosk"
            ? await joinKioskRentalWaitlistAction(payload)
            : await joinPublicRentalWaitlistAction({ slug, ...payload });
        if (res.error || !res.waitlist) {
          toast.error(res.error ?? t("errors.invalid_input"));
          return;
        }
        setWaitlistSuccess({
          ...res.waitlist,
          memberLinked: res.memberLinked,
        });
        setCustomerName("");
        setCustomerPhone("");
        setNote("");
        router.refresh();
      });
      return;
    }

    start(async () => {
      const payload = {
        resourceId: selectedResource.id,
        date: initialDay.date,
        time,
        durationMinutes,
        customerName,
        customerPhone,
        note: note || null,
      };
      const res =
        variant === "kiosk"
          ? await createKioskRentalBookingAction(payload)
          : await createPublicRentalBookingAction({ slug, ...payload });
      if (res.error || !res.booking) {
        toast.error(res.error ?? t("errors.invalid_input"));
        return;
      }
      setSuccess({
        ...res.booking,
        qrDataUrl: res.qrDataUrl,
        memberLinked: res.memberLinked,
      });
      setCustomerName("");
      setCustomerPhone("");
      setNote("");
      setTime("");
      router.refresh();
    });
  }

  const pendingApprovalSuccess =
    success &&
    success.status === "pending" &&
    success.depositStatus !== "unpaid" &&
    success.approvalRequired;
  const pendingDepositSuccess =
    success && success.status === "pending" && success.depositStatus === "unpaid";
  const successTitle = pendingDepositSuccess
    ? t("publicDepositSuccessTitle")
    : pendingApprovalSuccess
      ? t("publicPendingSuccessTitle")
      : t("publicSuccessTitle");
  const successDesc = success
    ? pendingDepositSuccess
      ? t("publicDepositSuccessDesc", {
          resource: success.resourceName,
          date: formatDate(success.startsAt),
          start: formatTime(success.startsAt),
          end: formatTime(success.endsAt),
          amount: satangToBaht(success.depositSatang),
          time: success.paymentDueAt
            ? formatDateTime(success.paymentDueAt)
            : "",
        })
      : pendingApprovalSuccess
        ? t("publicPendingSuccessDesc", {
            resource: success.resourceName,
            date: formatDate(success.startsAt),
            start: formatTime(success.startsAt),
            end: formatTime(success.endsAt),
          })
        : t("publicSuccessDesc", {
            resource: success.resourceName,
            date: formatDate(success.startsAt),
            start: formatTime(success.startsAt),
            end: formatTime(success.endsAt),
          })
    : "";

  if (waitlistSuccess) {
    return (
      <Card className="flex flex-col items-center gap-2 border-warning/40 bg-warning-surface py-6 text-center">
        <Clock className="size-10 text-warning" />
        <h2 className="text-base font-bold text-foreground">
          {t("waitlistJoinSuccessTitle")}
        </h2>
        <p className="text-sm text-foreground">
          {t("waitlistJoinSuccessDesc", {
            resource: waitlistSuccess.resourceName,
            date: formatDate(waitlistSuccess.startsAt),
            start: formatTime(waitlistSuccess.startsAt),
            end: formatTime(waitlistSuccess.endsAt),
          })}
        </p>
        {waitlistSuccess.memberLinked && (
          <p className="text-xs text-muted">{t("publicManageHint")}</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={handleBookAnother}
        >
          {t("publicBookAnother")}
        </Button>
      </Card>
    );
  }

  if (success) {
    return (
      <Card className="flex flex-col items-center gap-2 border-brand-200 bg-brand-50 py-6 text-center">
        <CheckCircle2 className="size-10 text-brand-600" />
        <h2 className="text-base font-bold text-foreground">{successTitle}</h2>
        <p className="text-sm text-foreground">{successDesc}</p>
        {pendingDepositSuccess && success.qrDataUrl && (
          <div className="mt-2 flex flex-col items-center gap-1.5">
            <QrCode className="size-4 text-muted" />
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL QR from server */}
            <img
              src={success.qrDataUrl}
              alt={t("depositQrTitle", {
                amount: satangToBaht(success.depositSatang),
              })}
              className="size-44 rounded-lg bg-card p-1"
            />
            <p className="max-w-xs text-xs text-muted">
              {t("depositQrHint")}
            </p>
          </div>
        )}
        {success.memberLinked && (
          <p className="text-xs text-muted">{t("publicManageHint")}</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={handleBookAnother}
        >
          {t("publicBookAnother")}
        </Button>
      </Card>
    );
  }

  const bookingSummary =
    selectedResource && selectedWindow ? (
      <div
        className={cn(
          "rounded-xl border p-3 text-sm",
          selectedFree
            ? "border-brand-200 bg-brand-50"
            : "border-warning/40 bg-warning-surface",
        )}
      >
        <p className="font-medium text-foreground">
          {t("publicSummaryTitle")}
        </p>
        <p className="mt-0.5 text-foreground">
          {t("publicSummaryLine", {
            resource: selectedResource.name,
            date: formatPublicRentalDate(initialDay.date),
            start: formatTime(selectedWindow.startsAt),
            end: formatTime(selectedWindow.endsAt),
          })}
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {t("bookingDurationOption", { minutes: durationMinutes })}
        </p>
        {selectedFree ? (
          <>
            <p className="mt-0.5 text-xs text-muted">
              {t("publicEstimate", {
                amount: satangToBaht(
                  estimateRentalChargeSatang(
                    selectedResource,
                    durationMinutes,
                  ),
                ),
              })}
            </p>
            {(requireApproval || depositSatang > 0) && (
              <div className="mt-1.5 flex flex-col gap-0.5 text-xs text-warning">
                {requireApproval && <p>{t("publicPendingNote")}</p>}
                {depositSatang > 0 && (
                  <p>
                    {t("publicDepositNote", {
                      amount: satangToBaht(depositSatang),
                      time: `${RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES} นาที`,
                    })}
                  </p>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="mt-1.5 text-xs font-medium text-warning">
            {t("publicSlotBusy")}
          </p>
        )}
      </div>
    ) : null;

  const waitlistNotice = selectedBusyForWaitlist ? (
    <div className="rounded-xl border border-warning/40 bg-warning-surface px-3 py-2 text-sm text-warning">
      <p className="font-medium">{t("waitlistJoinTitle")}</p>
      <p className="mt-0.5 text-xs">{t("waitlistJoinHint")}</p>
    </div>
  ) : null;

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <CalendarPlus className="size-4 text-muted" />
        {t("publicBookTitle")}
      </h2>

      <nav aria-label={t("publicStepNavAria")} className="flex flex-col gap-2">
        <p className="text-xs font-medium text-foreground sm:hidden">
          {t("publicStepOf", { current: step, total: TOTAL_STEPS })} ·{" "}
          {steps[step - 1].label}
        </p>
        <ol className="flex items-stretch gap-1.5">
          {steps.map((item, index) => {
            const stepNo = (index + 1) as BookingStep;
            const active = step === stepNo;
            const done = step > stepNo;
            return (
              <li
                key={item.id}
                aria-current={active ? "step" : undefined}
                className="flex min-w-0 flex-1 flex-col gap-1"
              >
                <span
                  className={cn(
                    "h-1 rounded-full",
                    done
                      ? "bg-brand-300"
                      : active
                        ? "bg-brand-500"
                        : "bg-muted-surface",
                  )}
                />
                <span
                  className={cn(
                    "hidden truncate text-xs font-medium sm:block",
                    active ? "text-foreground" : "text-muted",
                  )}
                >
                  {index + 1}. {item.label}
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {step === 1 && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {t("publicSlotsTitle")}
                </p>
                <p className="text-xs text-muted">
                  {formatPublicRentalDate(initialDay.date)}
                </p>
              </div>
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                {t("publicDateLabel")}
                <Input
                  key={initialDate}
                  id="publicDate"
                  type="date"
                  defaultValue={initialDate}
                  min={today}
                  max={maxDate}
                  disabled={loadingDay || pending}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-44"
                />
              </label>
            </div>

            {loadingDay && (
              <p className="flex items-center gap-1.5 text-xs text-muted">
                <Spinner className="size-3.5" />
                {t("publicLoadingSlots")}
              </p>
            )}

            <div
              className={cn(
                "flex flex-col gap-3 transition",
                loadingDay && "pointer-events-none opacity-50",
              )}
            >
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium text-foreground">
                  {t("bookingResource")}
                </p>
                <div
                  role="group"
                  aria-label={t("bookingResource")}
                  className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible sm:pb-0"
                >
                  {initialDay.resources.map((resource) => {
                    const isSelected = selectedResource?.id === resource.id;
                    return (
                      <button
                        key={resource.id}
                        type="button"
                        aria-pressed={isSelected}
                        disabled={pending || loadingDay}
                        onClick={() => handleResourceChange(resource.id)}
                        className={cn(
                          "flex min-w-[144px] shrink-0 flex-col gap-0.5 rounded-xl border bg-card px-3 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:cursor-not-allowed sm:min-w-0 sm:shrink",
                          isSelected
                            ? "border-brand-300 ring-1 ring-brand-200"
                            : "border-border hover:border-brand-300",
                        )}
                      >
                        <span className="flex items-start justify-between gap-1">
                          <span className="truncate text-sm font-medium text-foreground">
                            {resource.name}
                          </span>
                          {isSelected && (
                            <CheckCircle2 className="size-3.5 shrink-0 text-brand-600" />
                          )}
                        </span>
                        <span className="text-xs text-muted">
                          ฿{satangToBaht(resource.hourlyRateSatang)}
                          {t("publicPerHour")}
                        </span>
                        <span
                          className={cn(
                            "text-[11px]",
                            resource.busy.length === 0
                              ? "text-success"
                              : "text-warning",
                          )}
                        >
                          {resource.busy.length === 0
                            ? t("publicFree")
                            : t("publicBusy")}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedResource && (
                  <div className="rounded-xl border border-border bg-muted-surface/40 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        <Gamepad2 className="size-4 text-muted" />
                        {selectedResource.name}
                      </span>
                      <span className="text-muted">
                        {t("publicMinimum", {
                          minutes: selectedResource.minimumMinutes,
                        })}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {selectedResource.busy.length === 0 ? (
                        <span className="text-muted">
                          {t("publicFree")}
                        </span>
                      ) : (
                        <span className="text-muted">
                          {selectedResource.busy.map((b, i) => (
                            <span key={`${b.startsAt}-${i}`}>
                              {i > 0 ? " · " : ""}
                              {formatTime(b.startsAt)}–{formatTime(b.endsAt)}{" "}
                              {b.kind === "session"
                                ? t("publicBusySession")
                                : t("publicBusyBooking")}
                            </span>
                          ))}
                        </span>
                      )}
                      {selectedWindow && (
                        <span
                          className={cn(
                            "ml-auto font-medium",
                            selectedFree ? "text-success" : "text-warning",
                          )}
                        >
                          {t("publicAtSelectedTime")}:{" "}
                          {selectedFree
                            ? t("publicSlotFree")
                            : t("publicSlotBusy")}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {t("publicSlotTitle")}
                  </p>
                  <p className="text-xs text-muted">
                    {t("publicSlotStepHint")}
                  </p>
                </div>
                <FormField label={t("bookingDuration")} htmlFor="publicDuration">
                  <select
                    id="publicDuration"
                    value={durationMinutes}
                    onChange={(e) =>
                      setDurationMinutes(Number(e.target.value))
                    }
                    disabled={pending || loadingDay}
                    className={cn(SELECT_CLASS, "sm:w-40")}
                  >
                    {DURATIONS.map((m) => (
                      <option key={m} value={m}>
                        {t("bookingDurationOption", { minutes: m })}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>

              {slotOptions.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1">
                    <span className="inline-block size-2.5 rounded-sm border border-border bg-card" />
                    {t("publicSlotFree")}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block size-2.5 rounded-sm bg-muted-surface" />
                    {t("publicSlotBusy")}
                  </span>
                  {freeCount > 0 && (
                    <span className="ml-auto">
                      {t("publicSlotsAvailable", { count: freeCount })}
                    </span>
                  )}
                </div>
              )}

              {slotOptions.length === 0 ? (
                <p className="rounded-lg bg-warning-surface px-3 py-2 text-xs text-warning">
                  {t("publicNoSlots")}
                </p>
              ) : (
                <div className="grid max-h-32 grid-cols-4 gap-1.5 overflow-y-auto pr-1 sm:max-h-40">
                  {slotOptions.map((s) => (
                    <button
                      key={s.time}
                      type="button"
                      disabled={pending || loadingDay}
                      aria-pressed={time === s.time}
                      title={s.free ? undefined : t("publicWaitlistCta")}
                      onClick={() => setTime(s.time)}
                      className={cn(
                        "rounded-lg border px-2 py-1.5 text-xs font-medium transition",
                        time === s.time && s.free
                          ? "border-brand-500 bg-brand-500 text-on-brand"
                          : time === s.time && !s.free
                            ? "border-warning bg-warning-surface text-warning"
                            : s.free
                              ? "border-border bg-card text-foreground hover:border-brand-300 hover:bg-brand-50"
                              : "border-border bg-muted-surface text-muted line-through opacity-60 hover:border-warning hover:opacity-100",
                      )}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
              )}

              {slotOptions.length > 0 && freeCount < slotOptions.length && (
                <p className="text-xs text-muted">
                  {t("publicWaitlistSelectHint")}
                </p>
              )}
              {waitlistNotice}
              {!time && slotOptions.length > 0 && (
                <p className="text-xs text-muted">{t("publicSelectSlot")}</p>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={!canContinueSchedule}
                onClick={() => setStep(2)}
              >
                {t("publicNext")}
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="flex flex-col gap-3">
              {bookingSummary}
              {waitlistNotice}
              {selectedFree && (
                <p className="text-xs text-muted">{t("publicRuleHint")}</p>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() => setStep(1)}
              >
                <ArrowLeft className="size-4" />
                {t("publicBack")}
              </Button>
              <Button
                type="button"
                className="w-full sm:w-auto"
                disabled={
                  pending ||
                  !selectedResource ||
                  !selectedWindow ||
                  (!selectedFree && !selectedBusyForWaitlist)
                }
                onClick={() => setStep(3)}
              >
                {t("publicNext")}
                <ArrowRight className="size-4" />
              </Button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div className="flex flex-col gap-3">
              {bookingSummary}
              {waitlistNotice}
              <FormField label={t("bookingName")} htmlFor="publicName">
                <Input
                  id="publicName"
                  value={customerName}
                  maxLength={80}
                  autoComplete="name"
                  disabled={pending}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t("bookingPhone")} htmlFor="publicPhone">
                <Input
                  id="publicPhone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={customerPhone}
                  maxLength={30}
                  disabled={pending}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t("bookingNote")} htmlFor="publicNote">
                <Input
                  id="publicNote"
                  value={note}
                  maxLength={300}
                  disabled={pending}
                  onChange={(e) => setNote(e.target.value)}
                />
              </FormField>
              <p className="text-xs text-muted">{t("publicRuleHint")}</p>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() => setStep(2)}
              >
                <ArrowLeft className="size-4" />
                {t("publicBack")}
              </Button>
              <Button
                type="submit"
                loading={pending}
                className="w-full sm:w-auto"
                disabled={
                  !selectedResource ||
                  !selectedWindow ||
                  (!selectedFree && !selectedBusyForWaitlist) ||
                  loadingDay
                }
              >
                {pending
                  ? selectedFree
                    ? t("publicSubmitting")
                    : t("waitlistJoinSubmitting")
                  : selectedFree
                    ? t("publicSubmit")
                    : t("waitlistJoinSubmit")}
              </Button>
            </div>
          </>
        )}
      </form>
    </Card>
  );
}
