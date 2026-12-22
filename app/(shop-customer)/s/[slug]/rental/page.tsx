import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Gamepad2 } from "lucide-react";

import { shopBySlug } from "@/src/infrastructure/request/shop-lookups";
import { container } from "@/src/infrastructure/di/container";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { creditDayOf } from "@/src/domain/services/credit";
import { ListRentalAvailabilityUseCase } from "@/src/application/use-cases/rental/ListRentalAvailabilityUseCase";
import { GetCustomerRentalBookingsUseCase } from "@/src/application/use-cases/rental/GetCustomerRentalBookingsUseCase";
import { canCustomerCancelBooking } from "@/src/domain/services/rental-booking";
import { satangToBaht } from "@/src/presentation/lib/money";
import { formatTime } from "@/src/presentation/lib/format-date";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { Card } from "@/src/presentation/components/ui/Card";
import { PublicRentalBookingForm } from "@/src/presentation/components/rental/PublicRentalBookingForm";
import { CustomerRentalBookings } from "@/src/presentation/components/rental/CustomerRentalBookings";

export const dynamic = "force-dynamic";

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function ShopRentalPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const [{ slug }, { date }] = await Promise.all([params, searchParams]);
  const shop = await shopBySlug(slug);
  if (!shop) notFound();
  if (!isRentalEffective(shop)) notFound();

  const t = await getTranslations("rental");
  const today = creditDayOf(new Date(), "00:00");
  const maxDate = addDays(today, 30);
  const now = new Date();
  const [availability, myBookings] = await Promise.all([
    new ListRentalAvailabilityUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({ shopId: shop.id, date: date ?? null, now }),
    new GetCustomerRentalBookingsUseCase(
      container.shopRepository,
      container.customerDeviceRepository,
      container.rentalRepository,
    ).execute(slug, await getMemberToken(slug), now),
  ]);
  const canCancelIds = myBookings
    ? [...myBookings.upcoming, ...myBookings.history]
        .filter((b) => canCustomerCancelBooking(b, now))
        .map((b) => b.id)
    : [];

  const formResources = availability.resources.map((r) => ({
    id: r.resource.id,
    name: r.resource.name,
    hourlyRateSatang: r.resource.hourlyRateSatang,
    minimumMinutes: r.resource.minimumMinutes,
  }));

  return (
    <main className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 pt-6 pb-24">
      <div>
        <h1 className="text-xl font-bold text-foreground">{t("publicTitle")}</h1>
        <p className="mt-0.5 text-sm text-muted">{t("publicSubtitle")}</p>
      </div>

      {myBookings &&
        (myBookings.upcoming.length > 0 || myBookings.history.length > 0) && (
          <CustomerRentalBookings
            slug={slug}
            upcoming={myBookings.upcoming}
            history={myBookings.history}
            canCancelIds={canCancelIds}
          />
        )}

      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-semibold text-foreground">
          {t("publicSlotsTitle")}
        </h2>
        <form method="get" className="flex items-end gap-2">
          <label className="flex flex-1 flex-col gap-1 text-sm font-medium text-foreground">
            {t("publicDateLabel")}
            <input
              type="date"
              name="date"
              defaultValue={availability.date}
              min={today}
              max={maxDate}
              className="w-full rounded-lg border border-border bg-card px-3 py-2 text-foreground outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-on-brand transition hover:bg-brand-600"
          >
            {t("publicViewDate")}
          </button>
        </form>

        {availability.resources.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted">
            {t("publicNoResources")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {availability.resources.map(({ resource, busy }) => (
              <li
                key={resource.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Gamepad2 className="size-4 text-muted" />
                      {resource.name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      ฿{satangToBaht(resource.hourlyRateSatang)}
                      {t("publicPerHour")} ·{" "}
                      {t("publicMinimum", { minutes: resource.minimumMinutes })}
                    </p>
                  </div>
                  {busy.length === 0 ? (
                    <Badge tone="success">{t("publicFree")}</Badge>
                  ) : (
                    <Badge tone="warning">{t("publicBusy")}</Badge>
                  )}
                </div>
                {busy.length > 0 && (
                  <ul className="flex flex-col gap-1 text-xs text-muted">
                    {busy.map((b, i) => (
                      <li key={`${b.startsAt}-${i}`}>
                        {formatTime(b.startsAt)}–{formatTime(b.endsAt)} ·{" "}
                        {b.kind === "session"
                          ? t("publicBusySession")
                          : t("publicBusyBooking")}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <PublicRentalBookingForm
        key={availability.date}
        slug={slug}
        date={availability.date}
        today={today}
        maxDate={maxDate}
        resources={formResources}
      />
    </main>
  );
}
