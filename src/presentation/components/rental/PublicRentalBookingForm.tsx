"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarPlus, CheckCircle2 } from "lucide-react";

import { createPublicRentalBookingAction } from "@/src/presentation/actions/public-rental-actions";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatDate, formatTime } from "@/src/presentation/lib/format-date";
import { Button } from "@/src/presentation/components/ui/Button";
import { Card } from "@/src/presentation/components/ui/Card";
import { FormField } from "@/src/presentation/components/ui/FormField";
import { Input } from "@/src/presentation/components/ui/Input";
import { useToast } from "@/src/presentation/components/ui/Toast";

const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 300, 360, 420, 480];
const SELECT_CLASS =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200";

export interface PublicRentalResourceOption {
  id: string;
  name: string;
  hourlyRateSatang: number;
  minimumMinutes: number;
}

interface BookingSuccess {
  resourceName: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  memberLinked?: boolean;
}

export function PublicRentalBookingForm({
  slug,
  date,
  today,
  maxDate,
  resources,
}: {
  slug: string;
  date: string;
  today: string;
  maxDate: string;
  resources: PublicRentalResourceOption[];
}) {
  const t = useTranslations("rental");
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [resourceId, setResourceId] = useState(resources[0]?.id ?? "");
  const [formDate, setFormDate] = useState(date);
  const [time, setTime] = useState("10:00");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [note, setNote] = useState("");
  const [success, setSuccess] = useState<BookingSuccess | null>(null);

  if (resources.length === 0) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await createPublicRentalBookingAction({
        slug,
        resourceId,
        date: formDate,
        time,
        durationMinutes,
        customerName,
        customerPhone,
        note: note || null,
      });
      if (res.error || !res.booking) {
        toast.error(res.error ?? t("errors.invalid_input"));
        return;
      }
      setSuccess({ ...res.booking, memberLinked: res.memberLinked });
      setCustomerName("");
      setCustomerPhone("");
      setNote("");
      router.refresh();
    });
  }

  if (success) {
    return (
      <Card className="flex flex-col items-center gap-2 border-brand-200 bg-brand-50 py-6 text-center">
        <CheckCircle2 className="size-10 text-brand-600" />
        <h2 className="text-base font-bold text-foreground">
          {t("publicSuccessTitle")}
        </h2>
        <p className="text-sm text-foreground">
          {t("publicSuccessDesc", {
            resource: success.resourceName,
            date: formatDate(success.startsAt),
            start: formatTime(success.startsAt),
            end: formatTime(success.endsAt),
          })}
        </p>
        {success.memberLinked && (
          <p className="text-xs text-muted">{t("publicManageHint")}</p>
        )}
        <Button
          size="sm"
          variant="outline"
          className="mt-2"
          onClick={() => setSuccess(null)}
        >
          {t("publicBookAnother")}
        </Button>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <CalendarPlus className="size-4 text-muted" />
        {t("publicBookTitle")}
      </h2>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormField label={t("bookingResource")} htmlFor="publicResource">
          <select
            id="publicResource"
            value={resourceId}
            onChange={(e) => setResourceId(e.target.value)}
            className={SELECT_CLASS}
            required
          >
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · ฿{satangToBaht(r.hourlyRateSatang)}
                {t("publicPerHour")}
              </option>
            ))}
          </select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label={t("bookingDate")} htmlFor="publicDate">
            <Input
              id="publicDate"
              type="date"
              value={formDate}
              min={today}
              max={maxDate}
              onChange={(e) => setFormDate(e.target.value)}
              required
            />
          </FormField>
          <FormField label={t("bookingTime")} htmlFor="publicTime">
            <Input
              id="publicTime"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              required
            />
          </FormField>
        </div>
        <FormField label={t("bookingDuration")} htmlFor="publicDuration">
          <select
            id="publicDuration"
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
        <FormField label={t("bookingName")} htmlFor="publicName">
          <Input
            id="publicName"
            value={customerName}
            maxLength={80}
            onChange={(e) => setCustomerName(e.target.value)}
            required
          />
        </FormField>
        <FormField label={t("bookingPhone")} htmlFor="publicPhone">
          <Input
            id="publicPhone"
            type="tel"
            value={customerPhone}
            maxLength={30}
            onChange={(e) => setCustomerPhone(e.target.value)}
            required
          />
        </FormField>
        <FormField label={t("bookingNote")} htmlFor="publicNote">
          <Input
            id="publicNote"
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormField>
        <p className="text-xs text-muted">{t("publicRuleHint")}</p>
        <Button type="submit" loading={pending}>
          {pending ? t("publicSubmitting") : t("publicSubmit")}
        </Button>
      </form>
    </Card>
  );
}
