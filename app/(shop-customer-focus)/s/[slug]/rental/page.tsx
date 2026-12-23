import { notFound } from "next/navigation";

import { shopBySlug } from "@/src/infrastructure/request/shop-lookups";
import { container } from "@/src/infrastructure/di/container";
import { getMemberToken } from "@/src/infrastructure/auth/member";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { addDaysYmd, creditDayOf } from "@/src/domain/services/credit";
import { ListRentalAvailabilityUseCase } from "@/src/application/use-cases/rental/ListRentalAvailabilityUseCase";
import { GetCustomerRentalBookingsUseCase } from "@/src/application/use-cases/rental/GetCustomerRentalBookingsUseCase";
import { canCustomerCancelBooking } from "@/src/domain/services/rental-booking";
import {
  resolvePublicRentalDate,
  toPublicRentalDay,
} from "@/src/presentation/lib/rental-public";
import { PublicRentalBookingForm } from "@/src/presentation/components/rental/PublicRentalBookingForm";
import { CustomerRentalBookings } from "@/src/presentation/components/rental/CustomerRentalBookings";

export const dynamic = "force-dynamic";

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

  const now = new Date();
  const today = creditDayOf(now, "00:00");
  const maxDate = addDaysYmd(today, 30);
  const requestedDate = resolvePublicRentalDate(date, today, maxDate);

  const [availability, myBookings] = await Promise.all([
    new ListRentalAvailabilityUseCase(
      container.shopRepository,
      container.rentalRepository,
    ).execute({ shopId: shop.id, date: requestedDate, now }),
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

  return (
    <div className="flex flex-col gap-4">
      {myBookings &&
        (myBookings.upcoming.length > 0 ||
          myBookings.history.length > 0 ||
          myBookings.waitlist.length > 0) && (
          <CustomerRentalBookings
            slug={slug}
            upcoming={myBookings.upcoming}
            history={myBookings.history}
            waitlist={myBookings.waitlist}
            canCancelIds={canCancelIds}
          />
        )}

      <PublicRentalBookingForm
        slug={slug}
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
