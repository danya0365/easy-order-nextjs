import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CalendarDays, Settings, SlidersHorizontal } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { ListRentalBoardUseCase } from "@/src/application/use-cases/rental/ListRentalBoardUseCase";
import { RentalBoard } from "@/src/presentation/components/rental/RentalBoard";

export const dynamic = "force-dynamic";

export default async function ShopRentalPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("rental");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRentalEffective(shop)) notFound();

  const board = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("boardTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("boardSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/shop/rental/bookings"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <CalendarDays className="size-4" />
            {t("bookingsLink")}
          </Link>
          <Link
            href="/shop/rental/resources"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <SlidersHorizontal className="size-4" />
            {t("resourcesLink")}
          </Link>
          <Link
            href="/shop/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <Settings className="size-4" />
            {t("settingsLink")}
          </Link>
        </div>
      </div>
      <RentalBoard board={board} hasPromptpay={!!shop.promptpayTarget} />
    </div>
  );
}
