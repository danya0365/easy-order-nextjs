import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { GetPrintPricingUseCase } from "@/src/application/use-cases/print/SetPrintPricingUseCase";
import { PrintPricingForm } from "@/src/presentation/components/print-jobs/PrintPricingForm";

export const dynamic = "force-dynamic";

export default async function ShopPrintSettingsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("print");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isPrintEffective(shop)) notFound();

  const { rule, isDefault } = await new GetPrintPricingUseCase(
    container.printPricingRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href="/shop/print"
          className="mb-2 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("shopQueueTitle")}
        </Link>
        <h1 className="text-xl font-bold text-foreground">
          {t("settingsTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("settingsSubtitle")}</p>
      </div>
      <PrintPricingForm rule={rule} isDefault={isDefault} />
    </div>
  );
}
