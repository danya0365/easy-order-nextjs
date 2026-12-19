import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { TabsListView } from "@/src/presentation/views/tabs/TabsListView";

export const dynamic = "force-dynamic";

export default async function ShopTabsPage() {
  const { shopId } = await requireShopAccess();
  return <TabsListView shopId={shopId} />;
}
