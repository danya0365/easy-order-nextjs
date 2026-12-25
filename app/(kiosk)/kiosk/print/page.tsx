import { getTranslations } from "next-intl/server";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { loadKioskTabOption } from "@/src/presentation/lib/kiosk-server";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { PrintUploadForm } from "@/src/presentation/components/print-jobs/PrintUploadForm";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";

export const dynamic = "force-dynamic";

export default async function KioskPrintPage() {
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const t = await getTranslations("kiosk");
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
  if (!isPrintEffective(shop)) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          title={t("printDisabledTitle")}
          description={t("printDisabledDesc")}
        />
      </div>
    );
  }

  const tabOption = await loadKioskTabOption(shop.slug, shop.id);

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-10 pt-3">
      <KioskBackLink />
      <div className="mb-3 mt-2">
        <h1 className="text-xl font-bold text-foreground">
          {t("printTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("printSubtitle")}</p>
      </div>
      <PrintUploadForm
        variant="kiosk"
        slug={shop.slug}
        defaultName=""
        defaultPhone=""
        hasPromptpay={!!shop.promptpayTarget}
        tabOption={tabOption}
      />
    </div>
  );
}
