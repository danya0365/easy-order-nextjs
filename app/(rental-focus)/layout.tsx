import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { requireRentalManageAccess } from "@/src/infrastructure/auth/session";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { container } from "@/src/infrastructure/di/container";
import { requestMemo } from "@/src/infrastructure/request/request-memo";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { FocusShell } from "@/src/presentation/components/layout/FocusShell";
import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

export const dynamic = "force-dynamic";

/**
 * Focus shell for the rental attendant board (`/rental/attendant`): shared by
 * the shop owner / impersonating admin and branch_staff granted `rental_manage`.
 * Own route group so no shop/staff header, tab bar, or module nav leaks in.
 */
export default async function RentalFocusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { access, shop, t, tStaff, status } = await requestMemo(
    "layout:rental-focus",
    async () => {
      const access = await requireRentalManageAccess();
      const [shop, t, tStaff, { status }] = await Promise.all([
        container.shopRepository.findById(access.shopId),
        getTranslations("rental"),
        getTranslations("staffPages"),
        getBillingState(access.shopId),
      ]);
      return { access, shop, t, tStaff, status };
    },
  );
  if (!shop || !isRentalEffective(shop)) notFound();

  const { isStaff, canPosSell } = access;
  const backHref = isStaff
    ? canPosSell
      ? "/staff/pos"
      : "/staff/notifications"
    : "/shop/rental";
  const backLabel = isStaff
    ? tStaff(canPosSell ? "focusBackToPos" : "focusBackToNotifications")
    : t("backToBoard");

  const blocked = status.isPaused || status.isSuspended;

  return (
    <GroupIntlProvider group="rentalFocus">
      <FocusShell
        width="wide"
        backHref={backHref}
        backLabel={backLabel}
        title={t("attendantTitle")}
        subtitle={shop.name}
      >
        {status.isPaused ? (
          <div className="rounded-2xl bg-amber-50 p-6 text-center">
            <p className="text-lg font-semibold text-amber-800">
              {tStaff("shopPausedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tStaff("shopPausedBody")}
            </p>
          </div>
        ) : blocked ? (
          <div className="rounded-2xl bg-error-surface p-6 text-center">
            <p className="text-lg font-semibold text-error">
              {tStaff("shopSuspendedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {tStaff("shopSuspendedBody")}
            </p>
          </div>
        ) : (
          children
        )}
      </FocusShell>
    </GroupIntlProvider>
  );
}
