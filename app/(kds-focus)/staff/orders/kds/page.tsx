import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { withCustomerNotes } from "@/src/presentation/lib/order-notes";
import { ListRidersWithLoadUseCase } from "@/src/application/use-cases/rider/RiderUseCases";
import { OrderQueue } from "@/src/presentation/components/order/OrderQueue";

export const dynamic = "force-dynamic";

/** Staff live order queue display (focus mode, back to /staff/orders). */
export default async function StaffOrdersKdsPage() {
  const { shopId } = await requireStaffPagePermission("pos_sell");
  const [activeOrders, riders] = await Promise.all([
    container.orderRepository.listActiveByShop(shopId),
    new ListRidersWithLoadUseCase(
      container.riderRepository,
      container.orderRepository,
    ).execute(shopId),
  ]);
  const active = await withCustomerNotes(shopId, activeOrders);

  return (
    <OrderQueue
      activeOrders={active}
      historyInitial={[]}
      historyCursor={null}
      riders={riders
        .filter((r) => r.active && r.status === "approved")
        .map((r) => ({
          id: r.id,
          name: r.name,
          phone: r.phone,
          lineId: r.lineId,
          available: r.available,
          openJobs: r.openJobs,
          avatarUrl: r.avatarUrl,
        }))}
      kds
    />
  );
}
