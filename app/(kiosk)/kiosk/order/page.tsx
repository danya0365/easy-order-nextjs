import { getTranslations } from "next-intl/server";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { GetKioskMenuUseCase } from "@/src/application/use-cases/menu/GetKioskMenuUseCase";
import { loadOrderingExtras } from "@/src/application/use-cases/menu/MenuOptionUseCases";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { KioskOrdering } from "@/src/presentation/components/kiosk/KioskOrdering";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { loadKioskTabOption } from "@/src/presentation/lib/kiosk-server";

export const dynamic = "force-dynamic";

export default async function KioskOrderPage() {
  const t = await getTranslations("kiosk");
  const shopId = await getKioskShopId();
  if (!shopId) return <KioskNotActive />;

  const [shop, sections] = await Promise.all([
    container.shopRepository.findById(shopId),
    new GetKioskMenuUseCase(
      container.menuCategoryRepository,
      container.menuItemRepository,
    ).execute(shopId),
  ]);

  if (!shop) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState title={t("moduleUnavailableTitle")} description={t("moduleUnavailableDesc")} />
      </div>
    );
  }

  const extras = await loadOrderingExtras(
    container.platformSettingsRepository,
    container.menuOptionRepository,
    shop,
    sections.flatMap((sec) => sec.items.map((i) => i.id)),
  );
  const tabOption = await loadKioskTabOption(shop.slug, shopId);

  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-3">
        <KioskBackLink />
      </div>
      <KioskOrdering
        optionGroups={extras.optionGroups}
        itemDetailEnabled={extras.itemDetailEnabled}
        sections={sections}
        hasPromptpay={!!shop.promptpayTarget}
        shopName={shop.name}
        selfService={!!shop.selfService}
        tabOption={tabOption}
      />
    </>
  );
}
