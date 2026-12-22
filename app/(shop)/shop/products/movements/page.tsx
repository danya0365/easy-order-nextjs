import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRetailEffective } from "@/src/domain/services/retail";
import { ListInventoryMovementsUseCase } from "@/src/application/use-cases/retail/ListRetailUseCases";
import type { InventoryMovementType } from "@/src/domain/entities";
import { Card } from "@/src/presentation/components/ui/Card";
import { Badge } from "@/src/presentation/components/ui/Badge";
import { formatDateTime } from "@/src/presentation/lib/format-date";

export const dynamic = "force-dynamic";

const TYPE_KEY: Record<
  InventoryMovementType,
  "typePurchase" | "typeSale" | "typeAdjust" | "typeWaste" | "typeReturn"
> = {
  purchase: "typePurchase",
  sale: "typeSale",
  adjust: "typeAdjust",
  waste: "typeWaste",
  return: "typeReturn",
};

export default async function ShopInventoryMovementsPage() {
  const { shopId } = await requireShopAccess();
  const t = await getTranslations("retail");
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRetailEffective(shop)) notFound();

  const movements = await new ListInventoryMovementsUseCase(
    container.inventoryRepository,
  ).execute(shopId, { limit: 200 });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href="/shop/products"
          className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"
        >
          <ArrowLeft className="size-4" />
          {t("productsLink")}
        </Link>
        <h1 className="mt-1 text-xl font-bold text-foreground">
          {t("movementsTitle")}
        </h1>
        <p className="mt-0.5 text-sm text-muted">{t("movementsSubtitle")}</p>
      </div>

      {movements.length === 0 ? (
        <Card>
          <p className="py-6 text-center text-sm text-muted">
            {t("movementsEmpty")}
          </p>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {movements.map((m) => (
            <Card key={m.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    {m.productNameSnapshot}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateTime(m.createdAt)}
                    {m.note ? ` · ${m.note}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      m.type === "sale" || m.type === "waste"
                        ? "warning"
                        : "success"
                    }
                  >
                    {t(TYPE_KEY[m.type])}
                  </Badge>
                  <span
                    className={
                      m.qtyDelta < 0
                        ? "text-sm font-bold text-error"
                        : "text-sm font-bold text-success"
                    }
                  >
                    {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                  </span>
                  <span className="text-xs text-muted">
                    {t("movementBalance")} {m.balanceAfter}
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
