import { notFound } from "next/navigation";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { ListRentalResourcesUseCase } from "@/src/application/use-cases/rental/ListRentalBoardUseCase";
import { RentalResourcesManager } from "@/src/presentation/components/rental/RentalResourcesManager";

export const dynamic = "force-dynamic";

export default async function ShopRentalResourcesPage() {
  const { shopId } = await requireShopAccess();
  const shop = await container.shopRepository.findById(shopId);
  if (!shop) notFound();
  if (!isRentalEffective(shop)) notFound();

  const resources = await new ListRentalResourcesUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shopId);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <RentalResourcesManager resources={resources} />
    </div>
  );
}
