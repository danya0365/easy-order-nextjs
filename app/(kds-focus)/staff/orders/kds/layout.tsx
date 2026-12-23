import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import {
  requireStaffPagePermission,
} from "@/src/infrastructure/auth/session";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { container } from "@/src/infrastructure/di/container";
import { FocusShell } from "@/src/presentation/components/layout/FocusShell";
import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

export const dynamic = "force-dynamic";

/**
 * Focus shell for the staff live order queue display (`/staff/orders/kds`).
 * Requires `pos_sell` (staff advance orders / confirm payment in the queue).
 * Back returns to the staff orders lookup page.
 */
export default async function StaffKdsFocusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { shopId } = await requireStaffPagePermission("pos_sell");
  const [shop, tOrder, tLayout, { status }] = await Promise.all([
    container.shopRepository.findById(shopId),
    getTranslations("order"),
    getTranslations("layout"),
    getBillingState(shopId),
  ]);
  if (!shop) notFound();

  const blocked = status.isPaused || status.isSuspended;

  return (
    <GroupIntlProvider group="kdsFocus">
      <FocusShell
        width="wide"
        backHref="/staff/orders"
        backLabel={tOrder("kdsBack")}
        title={tOrder("kdsTitle")}
        subtitle={shop.name}
      >
        {status.isPaused ? (
          <div className="rounded-2xl bg-warning-surface p-6 text-center">
            <p className="text-lg font-semibold text-warning">
              {tLayout("focusPausedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tLayout("focusPausedBody")}
            </p>
          </div>
        ) : blocked ? (
          <div className="rounded-2xl bg-error-surface p-6 text-center">
            <p className="text-lg font-semibold text-error">
              {tLayout("focusSuspendedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tLayout("focusSuspendedBody")}
            </p>
          </div>
        ) : (
          children
        )}
      </FocusShell>
    </GroupIntlProvider>
  );
}
