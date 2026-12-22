import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { PosPageView } from "@/src/presentation/views/pos/PosPageView";

export const dynamic = "force-dynamic";

export default async function ShopPosPage() {
  const { shopId } = await requireShopAccess();
  return (
    <PosPageView shopId={shopId} basePath="/shop" canManageShift />
  );
}
