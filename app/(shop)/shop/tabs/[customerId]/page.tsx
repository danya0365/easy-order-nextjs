import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { TabDetailView } from "@/src/presentation/views/tabs/TabDetailView";

export const dynamic = "force-dynamic";

// NOTE: no loading.tsx may wrap this segment — notFound() must run before the
// response streams so cross-shop / unknown ids get a real HTTP 404.
export default async function ShopTabDetailPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const [{ customerId }, { shopId }] = await Promise.all([
    params,
    requireShopAccess(),
  ]);
  return <TabDetailView shopId={shopId} customerId={customerId} />;
}
