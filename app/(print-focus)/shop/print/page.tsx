import { notFound } from "next/navigation";

import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import { ListShopPrintJobsUseCase } from "@/src/application/use-cases/print/ListShopPrintJobsUseCase";
import { ShopPrintQueue } from "@/src/presentation/components/print-jobs/ShopPrintQueue";
import { WalkInPrintForm } from "@/src/presentation/components/print-jobs/WalkInPrintForm";

export const dynamic = "force-dynamic";

export default async function ShopPrintQueuePage() {
  const { shopId } = await requireShopAccess();
  const shop = await container.shopRepository.findById(shopId);
  if (!shop || !isPrintEffective(shop)) notFound();

  const jobs = await new ListShopPrintJobsUseCase(
    container.shopRepository,
    container.printJobRepository,
  ).execute(shopId);

  return (
    <div className="flex flex-col gap-4">
      <WalkInPrintForm />
      <ShopPrintQueue jobs={jobs} />
    </div>
  );
}
