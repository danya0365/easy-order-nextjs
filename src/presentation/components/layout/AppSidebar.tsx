"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { BRAND } from "@/src/config/brand";
import { logoutAction } from "@/src/presentation/actions/auth-actions";
import { Logo } from "@/src/presentation/components/layout/Logo";
import {
  matchActiveAppHref,
  resolveAppNavSections,
  type AppNavKey,
  type AppNavOptions,
} from "@/src/presentation/components/layout/app-nav";
import { ThemeSwitcher } from "@/src/presentation/components/ThemeSwitcher";
import { cn } from "@/src/presentation/components/ui/cn";
import { useSidebarStore } from "@/src/presentation/stores/sidebar.store";

/**
 * Desktop (lg+) sidebar for authenticated back-office shells (shop / staff /
 * admin). Hidden on smaller screens where `AppTabBar` stays in charge.
 * Navigation comes from the shared `app-nav.ts` config; the footer carries
 * skin switcher + account/logout on desktop. Collapse state persists locally.
 */
export function AppSidebar({
  nav,
  homeHref,
  role,
  userEmail,
  options,
}: {
  nav: AppNavKey;
  homeHref: string;
  role: string;
  userEmail: string;
  options?: AppNavOptions;
}) {
  const t = useTranslations("layout");
  const pathname = usePathname() ?? "";
  const collapsed = useSidebarStore((s) => s.collapsed);
  const toggleCollapsed = useSidebarStore((s) => s.toggle);
  const sections = resolveAppNavSections(nav, options);
  const activeHref = matchActiveAppHref(
    pathname,
    sections.flatMap((section) => section.items),
  );

  // Rehydrate from localStorage after mount (store uses skipHydration so the
  // first render matches the server — no hydration mismatch).
  useEffect(() => {
    useSidebarStore.persist.rehydrate();
  }, []);

  const toggleLabel = t(collapsed ? "sidebarExpand" : "sidebarCollapse");

  const logoutButton = (
    <form action={logoutAction}>
      <button
        type="submit"
        aria-label={t("logout")}
        title={t("logout")}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-foreground transition hover:bg-muted-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
      >
        <LogOut className="size-4" />
      </button>
    </form>
  );

  return (
    <aside
      data-testid="app-sidebar"
      data-collapsed={collapsed ? "true" : "false"}
      aria-label={t("appSidebarAria")}
      className={cn(
        "hidden shrink-0 flex-col border-r border-border bg-card lg:sticky lg:top-0 lg:flex lg:h-screen",
        collapsed ? "lg:w-16" : "lg:w-64",
      )}
    >
      <div
        className={cn(
          "shrink-0",
          collapsed ? "px-2 pt-3" : "px-3 pt-4",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-1",
            collapsed ? "flex-col" : "mb-1",
          )}
        >
          <Link
            href={homeHref}
            title={collapsed ? `${BRAND.name} · ${role}` : undefined}
            aria-label={collapsed ? `${BRAND.name} · ${role}` : undefined}
            className={cn(
              "flex min-w-0 items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-muted-surface",
              collapsed ? "justify-center" : "flex-1",
            )}
          >
            <Logo className="size-8 shrink-0 rounded-lg" />
            {!collapsed && (
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold text-foreground">
                  {BRAND.name}
                </span>
                <span className="block truncate text-xs text-muted">{role}</span>
              </span>
            )}
          </Link>
          <button
            type="button"
            data-testid="sidebar-toggle"
            onClick={toggleCollapsed}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            title={toggleLabel}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-muted-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
          </button>
        </div>
      </div>

      <nav
        aria-label={t("appSidebarAria")}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-y-auto",
          collapsed ? "gap-2 px-2 py-2" : "gap-4 px-3 pt-2 pb-4",
        )}
      >
          {sections.map((section) => (
            <div
              key={section.key}
              className={cn(
                "flex flex-col gap-0.5",
                collapsed &&
                  "border-t border-border pt-2 first:border-t-0 first:pt-0",
              )}
            >
              <p
                className={
                  collapsed
                    ? "sr-only"
                    : "px-3 pb-1 text-[11px] font-bold tracking-wide text-muted uppercase"
                }
              >
                {t(section.titleKey)}
              </p>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.href === activeHref;
                const label = t(item.label);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    aria-label={collapsed ? label : undefined}
                    title={collapsed ? label : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
                      collapsed
                        ? "justify-center px-0 py-2.5"
                        : "px-3 py-2",
                      isActive
                        ? "bg-brand-500 text-on-brand shadow-sm"
                        : "text-muted hover:bg-muted-surface hover:text-foreground",
                    )}
                  >
                    <Icon className="size-[18px] shrink-0" />
                    <span className={collapsed ? "sr-only" : "truncate"}>
                      {label}
                    </span>
                  </Link>
                );
              })}
            </div>
          ))}
      </nav>

      <div
        className={cn(
          "shrink-0 border-t border-border",
          collapsed
            ? "flex flex-col items-center gap-2 px-2 py-3"
            : "px-3 py-3",
        )}
      >
        {!collapsed && (
          <div className="mb-2 flex items-center gap-2">
            <p
              className="min-w-0 flex-1 truncate text-xs text-muted"
              title={userEmail}
            >
              {userEmail}
            </p>
            {logoutButton}
          </div>
        )}
        <ThemeSwitcher
          labels={false}
          variant={collapsed ? "menu" : "pill"}
          menuPlacement="up"
        />
        {collapsed && logoutButton}
      </div>
    </aside>
  );
}
