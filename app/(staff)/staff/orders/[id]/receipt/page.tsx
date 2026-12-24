import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { OrderReceiptView } from "@/src/presentation/views/pos/OrderReceiptView";

export const dynamic = "force-dynamic";

export default async function StaffOrderReceiptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { shopId } = await requireStaffPagePermission(
    "pos_sell",
    "pos_refund",
    "pos_shift",
    "credit_collect",
  );
  return (
    <OrderReceiptView
      shopId={shopId}
      orderId={id}
      backHref={`/staff/orders/${id}`}
    />
  );
}
