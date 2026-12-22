import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { ShiftPageView } from "@/src/presentation/views/shift/ShiftPageView";

export const dynamic = "force-dynamic";

export default async function ShopShiftsPage() {
  const { shopId } = await requireShopAccess();
  return (
    <ShiftPageView shopId={shopId} showDailyReport canManage />
  );
}
