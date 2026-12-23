import { notFound } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Gamepad2 } from "lucide-react";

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
        <Link
          href="/rental/attendant"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-brand-500 px-4 py-2.5 text-sm font-medium text-on-brand shadow-sm transition hover:bg-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
        >
          <Gamepad2 className="size-4" />
          {t("attendantOpen")}
        </Link>
      </div>
      <RentalBoard board={board} hasPromptpay={!!shop.promptpayTarget} />
    </div>
  );
}
