import { getTranslations } from "next-intl/server";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { addDaysYmd, creditDayOf } from "@/src/domain/services/credit";
import { ListRentalAvailabilityUseCase } from "@/src/application/use-cases/rental/ListRentalAvailabilityUseCase";
import {
  resolvePublicRentalDate,
  toPublicRentalDay,
} from "@/src/presentation/lib/rental-public";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { PublicRentalBookingForm } from "@/src/presentation/components/rental/PublicRentalBookingForm";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

export const dynamic = "force-dynamic";

export default async function KioskRentalPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const t = await getTranslations("kiosk");
  const { date } = await searchParams;
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          title={t("moduleUnavailableTitle")}
          description={t("moduleUnavailableDesc")}
        />
      </div>
    );
  }
  if (!isRentalEffective(shop)) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          title={t("rentalDisabledTitle")}
          description={t("rentalDisabledDesc")}
        />
      </div>
    );
  }

  const now = new Date();
  const today = creditDayOf(now, "00:00");
  const maxDate = addDaysYmd(today, 30);
  const requestedDate = resolvePublicRentalDate(date, today, maxDate);
  const availability = await new ListRentalAvailabilityUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute({ shopId: shop.id, date: requestedDate, now });

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
      <KioskBackLink />
      <div className="mb-3 mt-2">
        <h1 className="text-xl font-bold text-foreground">
          {t("rentalTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("rentalSubtitle")}</p>
      </div>
      <PublicRentalBookingForm
        variant="kiosk"
        slug={shop.slug}
        today={today}
        maxDate={maxDate}
        initialDate={availability.date}
        initialDay={toPublicRentalDay(availability)}
        nowISO={now.toISOString()}
        requireApproval={shop.rentalBookingRequireApproval}
        depositSatang={shop.rentalBookingDepositSatang}
      />
    </div>
  );
}
