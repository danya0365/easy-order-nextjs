import { getTranslations } from "next-intl/server";

import { requireRole } from "@/src/infrastructure/auth/session";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { requestMemo } from "@/src/infrastructure/request/request-memo";
import { hasStaffPermission } from "@/src/domain/types/permissions";
import { FocusShell } from "@/src/presentation/components/layout/FocusShell";
import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

export const dynamic = "force-dynamic";

/**
 * Focus shell for the staff home (`/staff`, taking an order at the counter).
 * Own route group so it never inherits the staff AppHeader/AppTabBar; back
 * returns to the main staff POS shell (`/staff/pos`, or notifications when the
 * operator lacks `pos_sell`).
 */
export default async function StaffFocusLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, t, tOrder, status } = await requestMemo(
    "layout:staff-focus",
    async () => {
      const user = await requireRole("branch_staff");
      const [t, tOrder, { status }] = await Promise.all([
        getTranslations("staffPages"),
        getTranslations("order"),
        getBillingState(user.shopId!),
      ]);
      return { user, t, tOrder, status };
    },
  );

  const blocked = status.isPaused || status.isSuspended;
  const canPos = hasStaffPermission(user, "pos_sell");

  return (
    <GroupIntlProvider group="staff">
      <FocusShell
        width="wide"
        backHref={canPos ? "/staff/pos" : "/staff/notifications"}
        backLabel={t(canPos ? "focusBackToPos" : "focusBackToNotifications")}
        title={tOrder("newOrderTitle")}
        subtitle={t("roleStaff")}
      >
        {status.isPaused ? (
          <div className="rounded-2xl bg-amber-50 p-6 text-center">
            <p className="text-lg font-semibold text-amber-800">
              {t("shopPausedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">{t("shopPausedBody")}</p>
          </div>
        ) : blocked ? (
          <div className="rounded-2xl bg-error-surface p-6 text-center">
            <p className="text-lg font-semibold text-error">
              {t("shopSuspendedTitle")}
            </p>
            <p className="mt-1 text-sm text-muted">{t("shopSuspendedBody")}</p>
          </div>
        ) : (
          children
        )}
      </FocusShell>
    </GroupIntlProvider>
  );
}
