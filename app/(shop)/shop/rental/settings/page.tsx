import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { Card, CardHeader } from "@/src/presentation/components/ui/Card";
import { RentalModuleForm } from "@/src/presentation/components/rental/RentalModuleForm";

export const dynamic = "force-dynamic";

export default async function ShopRentalSettingsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("rental");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop || !shop.rentalAllowedByAdmin) notFound();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="shrink-0">
        <h1 className="text-lg font-bold text-foreground sm:text-xl">
          {t("settingsPageTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          {t("settingsPageSubtitle")}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <Card>
          <CardHeader
            title={t("moduleTitle")}
            subtitle={t("moduleSubtitle")}
          />
          <RentalModuleForm
            rentalEnabled={shop.rentalEnabled}
            requireApproval={shop.rentalBookingRequireApproval}
            depositSatang={shop.rentalBookingDepositSatang}
          />
        </Card>
      </div>
    </div>
  );
}
