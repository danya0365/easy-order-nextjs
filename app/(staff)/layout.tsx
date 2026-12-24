import { getTranslations } from "next-intl/server";

import { requireRole } from "@/src/infrastructure/auth/session";
import { getBillingState } from "@/src/infrastructure/auth/billing-guard";
import { container } from "@/src/infrastructure/di/container";
import { requestMemo } from "@/src/infrastructure/request/request-memo";
import { AppHeader } from "@/src/presentation/components/layout/AppHeader";
import { AppSidebar } from "@/src/presentation/components/layout/AppSidebar";
import { AppTabBar } from "@/src/presentation/components/layout/AppTabBar";
import { AppVersion } from "@/src/presentation/components/layout/AppVersion";
import { GroupIntlProvider } from "@/src/i18n/GroupIntlProvider";

export default async function StaffLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Memoized: vinext probes then renders the layout — run once, in parallel.
  const { user, t, status, unread } = await requestMemo("layout:staff", async () => {
    const user = await requireRole("branch_staff");
    const [t, { status }, unread] = await Promise.all([
      getTranslations("staffPages"),
      getBillingState(user.shopId!),
      container.notificationRepository.countUnread(user.id),
    ]);
    return { user, t, status, unread };
  });

  const blocked = status.isPaused || status.isSuspended;
  const role = t("roleStaff");

  return (
    <GroupIntlProvider group="staff">
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <AppSidebar
        nav="staff"
        homeHref="/staff"
        role={role}
        options={{ staffPermissions: user.permissions }}
      />
      <div
        data-app-content
        className="flex min-h-dvh min-w-0 flex-1 flex-col"
      >
        <AppHeader
          role={role}
          userEmail={user.email}
          notifications={{ href: "/staff/notifications", unread }}
        />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-[calc(env(safe-area-inset-bottom)+5rem)] lg:pb-8">
          {status.isPaused ? (
            <div className="rounded-2xl bg-amber-50 p-6 text-center">
              <p className="text-lg font-semibold text-amber-800">{t("shopPausedTitle")}</p>
              <p className="mt-1 text-sm text-muted">{t("shopPausedBody")}</p>
            </div>
          ) : blocked ? (
            <div className="rounded-2xl bg-error-surface p-6 text-center">
              <p className="text-lg font-semibold text-error">{t("shopSuspendedTitle")}</p>
              <p className="mt-1 text-sm text-muted">{t("shopSuspendedBody")}</p>
            </div>
          ) : (
            children
          )}
          <AppVersion />
        </main>
        <AppTabBar nav="staff" staffPermissions={user.permissions} />
      </div>
    </div>
    </GroupIntlProvider>
  );
}
