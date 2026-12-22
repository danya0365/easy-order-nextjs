import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { creditDayOf } from "@/src/domain/services/credit";
import { ListShopRentalBookingsUseCase } from "@/src/application/use-cases/rental/ListShopRentalBookingsUseCase";
import { RentalBookingsManager } from "@/src/presentation/components/rental/RentalBookingsManager";

export const dynamic = "force-dynamic";

export default async function ShopRentalBookingsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("rental");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRentalEffective(shop)) notFound();

  const data = await new ListShopRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href="/shop/rental"
          className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("backToBoard")}
        </Link>
        <h1 className="text-xl font-bold text-foreground">
          {t("bookingsTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("bookingsSubtitle")}</p>
      </div>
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
