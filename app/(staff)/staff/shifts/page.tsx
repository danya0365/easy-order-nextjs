import { hasStaffPermission } from "@/src/domain/types/permissions";
import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { ShiftPageView } from "@/src/presentation/views/shift/ShiftPageView";

export const dynamic = "force-dynamic";

export default async function StaffShiftsPage() {
  const { user, shopId } = await requireStaffPagePermission(
    "pos_shift",
    "pos_sell",
    "pos_refund",
  );
  return (
    <ShiftPageView
      shopId={shopId}
      showDailyReport={false}
      canManage={hasStaffPermission(user, "pos_shift")}
    />
  );
}
