import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { History } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRetailEffective } from "@/src/domain/services/retail";
import { ListProductsUseCase } from "@/src/application/use-cases/retail/ListRetailUseCases";
import { ProductsManager } from "@/src/presentation/components/retail/ProductsManager";

export const dynamic = "force-dynamic";

export default async function ShopProductsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("retail");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRetailEffective(shop)) notFound();

  const products = await new ListProductsUseCase(
    container.productRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">{t("pageTitle")}</h1>
          <p className="mt-0.5 text-sm text-muted">{t("pageSubtitle")}</p>
        </div>
        <Link
          href="/shop/products/movements"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
        >
          <History className="size-4" />
          {t("movementsLink")}
        </Link>
      </div>
      <ProductsManager products={products} />
    </div>
  );
}
