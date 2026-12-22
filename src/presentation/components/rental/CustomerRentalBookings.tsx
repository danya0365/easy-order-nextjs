"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarClock, XCircle } from "lucide-react";

import type { RentalBookingView } from "@/src/domain/entities";
import { cancelPublicRentalBookingAction } from "@/src/presentation/actions/public-rental-actions";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { useToast } from "@/src/presentation/components/ui/Toast";

function statusTone(status: RentalBookingView["status"]) {
  switch (status) {
    case "booked":
      return "brand" as const;
    case "seated":
      return "success" as const;
    case "no_show":
      return "warning" as const;
    default:
      return "neutral" as const;
  }
}

function statusKey(status: RentalBookingView["status"]) {
  switch (status) {
    case "booked":
      return "bookingStatusBooked" as const;
    case "seated":
      return "bookingStatusSeated" as const;
    case "cancelled":
      return "bookingStatusCancelled" as const;
    default:
      return "bookingStatusNoShow" as const;
  }
}

export function CustomerRentalBookings({
  slug,
  upcoming,
  history,
  canCancelIds,
}: {
  slug: string;
  upcoming: RentalBookingView[];
  history: RentalBookingView[];
  canCancelIds: string[];
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const cancellable = new Set(canCancelIds);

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
          {upcoming.map((b) => (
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
              {cancellable.has(b.id) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => handleCancel(b)}
                  className="self-start"
                >
                  <XCircle className="size-3.5" />
                  {t("myBookingCancel")}
                </Button>
              )}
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
