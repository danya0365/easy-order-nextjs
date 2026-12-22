import { requireShopAccess } from "@/src/infrastructure/auth/session";
import { OrderReceiptView } from "@/src/presentation/views/pos/OrderReceiptView";

export const dynamic = "force-dynamic";

export default async function ShopOrderReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { shopId } = await requireShopAccess();
  return (
    <OrderReceiptView
      shopId={shopId}
      orderId={id}
      backHref={`/shop/orders/${id}`}
    />
  );
}
