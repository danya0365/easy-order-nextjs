import { getTranslations } from "next-intl/server";
import { ShoppingBag } from "lucide-react";

import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { container } from "@/src/infrastructure/di/container";
import { ListSellableProductsUseCase } from "@/src/application/use-cases/retail/ListRetailUseCases";
import { isProductSellable, isRetailEffective } from "@/src/domain/services/retail";
import { KioskNotActive } from "@/src/presentation/components/kiosk/KioskNotActive";
import { KioskBackLink } from "@/src/presentation/components/kiosk/KioskBackLink";
import { KioskRetail } from "@/src/presentation/components/kiosk/KioskRetail";
import { EmptyState } from "@/src/presentation/components/ui/EmptyState";
import { loadKioskTabOption } from "@/src/presentation/lib/kiosk-server";

export const dynamic = "force-dynamic";

export default async function KioskRetailPage() {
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
  if (!isRetailEffective(shop)) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <KioskBackLink />
        <EmptyState
          icon={<ShoppingBag />}
          title={t("retailDisabledTitle")}
          description={t("retailDisabledDesc")}
        />
      </div>
    );
  }

  const [allProducts, tabOption] = await Promise.all([
    new ListSellableProductsUseCase(container.productRepository).execute(shopId),
    loadKioskTabOption(shop.slug, shopId),
  ]);
  const products = allProducts.filter(isProductSellable);

  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-4 pt-3">
        <KioskBackLink />
      </div>
      <KioskRetail
        products={products}
        hasPromptpay={!!shop.promptpayTarget}
        selfService={!!shop.selfService}
        tabOption={tabOption}
      />
    </>
  );
}
