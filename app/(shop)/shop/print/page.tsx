import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Settings, SlidersHorizontal } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { ListShopPrintJobsUseCase } from "@/src/application/use-cases/print/ListShopPrintJobsUseCase";
import { ShopPrintQueue } from "@/src/presentation/components/print-jobs/ShopPrintQueue";
import { WalkInPrintForm } from "@/src/presentation/components/print-jobs/WalkInPrintForm";

export const dynamic = "force-dynamic";

export default async function ShopPrintQueuePage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("print");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isPrintEffective(shop)) notFound();

  const jobs = await new ListShopPrintJobsUseCase(
    container.shopRepository,
    container.printJobRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">
            {t("shopQueueTitle")}
          </h1>
          <p className="mt-0.5 text-sm text-muted">{t("shopQueueSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/shop/print/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <SlidersHorizontal className="size-4" />
            {t("settingsLink")}
          </Link>
          <Link
            href="/shop/settings"
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <Settings className="size-4" />
            {t("moduleTitle")}
          </Link>
        </div>
      </div>
      <WalkInPrintForm />
      <ShopPrintQueue jobs={jobs} />
    </div>
  );
}
