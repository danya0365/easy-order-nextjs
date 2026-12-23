import { notFound } from "next/navigation";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { creditDayOf } from "@/src/domain/services/credit";
import { ListShopRentalBookingsUseCase } from "@/src/application/use-cases/rental/ListShopRentalBookingsUseCase";
import { RentalBookingsManager } from "@/src/presentation/components/rental/RentalBookingsManager";

export const dynamic = "force-dynamic";

export default async function ShopRentalBookingsPage() {
  const { shopId } = await requireShopAccess();
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRentalEffective(shop)) notFound();

  const data = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shopId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RentalBookingsManager
        upcoming={data.upcoming}
        history={data.history}
        waitlist={data.waitlist}
        resources={data.resources}
        noShowCounts={data.noShowCounts}
        today={creditDayOf(new Date(), "00:00")}
      />
    </div>
  );
}
