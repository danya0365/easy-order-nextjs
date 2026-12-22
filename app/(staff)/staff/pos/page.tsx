import { hasStaffPermission } from "@/src/domain/types/permissions";
import { requireStaffPagePermission } from "@/src/infrastructure/auth/session";
import { PosPageView } from "@/src/presentation/views/pos/PosPageView";

export const dynamic = "force-dynamic";

export default async function StaffPosPage() {
  const { user, shopId } = await requireStaffPagePermission("pos_sell");
  return (
    <PosPageView
      shopId={shopId}
      basePath="/staff"
      canManageShift={hasStaffPermission(user, "pos_shift")}
    />
  );
}
