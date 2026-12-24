import Link from "next/link";
import type { ReactNode } from "react";
import { Bell, LogOut } from "lucide-react";
import { useTranslations } from "next-intl";

import { logoutAction } from "@/src/presentation/actions/auth-actions";
import { HEADER_ICON_BTN, SiteHeader } from "@/src/presentation/components/layout/SiteHeader";
import { Logo } from "@/src/presentation/components/layout/Logo";
import { BRAND } from "@/src/config/brand";

interface AppHeaderProps {
  /** App name, always shown. Defaults to the central brand name. */
  brand?: string;
  /** Role suffix shown only on sm+ (e.g. "ร้านค้า"). */
  role?: string;
  /** Bell link + unread badge; omit to hide the bell (e.g. staff). */
  notifications?: { href: string; unread: number };
  /** Extra header action rendered before the bell (e.g. the credit balance pill). */
  extra?: ReactNode;
}

/**
 * Back-office header (shop / staff / admin) on top of the shared SiteHeader:
 * mobile brand + notifications bell + mobile skin switcher/account controls.
 * Navigation lives in the desktop sidebar (`AppSidebar`, lg+) and the mobile
 * bottom tab bar (`AppTabBar`, below lg). On desktop the sidebar owns brand,
 * skin switcher, email and logout too, so this header keeps only the page
 * utility actions (credit badge, bell).
 */
export function AppHeader({
  brand = BRAND.name,
  role,
  notifications,
  extra,
}: AppHeaderProps) {
  const t = useTranslations("layout");
  return (
    <SiteHeader
      left={
        <div className="flex min-w-0 items-center gap-2 lg:hidden">
          <Logo className="size-8 shrink-0 rounded-lg" />
          <span className="shrink-0 whitespace-nowrap font-bold text-brand-700">{brand}</span>
          {role && <span className="hidden truncate text-muted sm:inline">· {role}</span>}
        </div>
      }
      actions={
        <>
        {extra}
        {notifications && (
          <Link
            href={notifications.href}
            aria-label={
              notifications.unread > 0
                ? t("notificationsAriaUnread", { count: notifications.unread })
                : t("notificationsAria")
            }
            className={HEADER_ICON_BTN}
          >
            <Bell className="size-5" />
            {notifications.unread > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-4 text-on-brand">
                {notifications.unread > 9 ? "9+" : notifications.unread}
              </span>
            )}
          </Link>
        )}
        </>
      }
      trailing={
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:hidden">
          <form action={logoutAction}>
            <button
              type="submit"
              aria-label={t("logout")}
              title={t("logout")}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border px-2.5 py-1.5 text-foreground transition hover:bg-muted-surface sm:px-3"
            >
              <LogOut className="size-4 shrink-0" />
              <span className="hidden sm:inline">{t("logout")}</span>
            </button>
          </form>
        </div>
      }
      hideThemeOnDesktop
    />
  );
}
