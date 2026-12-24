"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

import { BRAND } from "@/src/config/brand";
import { Logo } from "@/src/presentation/components/layout/Logo";
import {
  matchActiveAppHref,
  resolveAppNavSections,
  type AppNavKey,
  type AppNavOptions,
} from "@/src/presentation/components/layout/app-nav";
import { cn } from "@/src/presentation/components/ui/cn";

/**
 * Desktop (lg+) sidebar for authenticated back-office shells (shop / staff /
 * admin). Hidden on smaller screens where `AppTabBar` stays in charge.
 * Navigation comes from the shared `app-nav.ts` config.
 */
export function AppSidebar({
  nav,
  homeHref,
  role,
  options,
}: {
  nav: AppNavKey;
  homeHref: string;
  role: string;
  options?: AppNavOptions;
}) {
  const t = useTranslations("layout");
  const pathname = usePathname() ?? "";
  const sections = resolveAppNavSections(nav, options);
  const activeHref = matchActiveAppHref(
    pathname,
    sections.flatMap((section) => section.items),
  );

  return (
    <aside
      data-testid="app-sidebar"
      className="hidden w-64 shrink-0 flex-col border-r border-border bg-card lg:sticky lg:top-0 lg:flex lg:h-screen"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
        <Link
          href={homeHref}
          className="mb-4 flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-muted-surface"
        >
          <Logo className="size-8 shrink-0 rounded-lg" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-foreground">
              {BRAND.name}
            </span>
            <span className="block truncate text-xs text-muted">{role}</span>
          </span>
        </Link>

        <nav
          aria-label={t("appSidebarAria")}
          className="flex flex-col gap-4"
        >
          {sections.map((section) => (
            <div key={section.key} className="flex flex-col gap-0.5">
              <p className="px-3 pb-1 text-[11px] font-bold tracking-wide text-muted uppercase">
                {t(section.titleKey)}
              </p>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.href === activeHref;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
                      isActive
                        ? "bg-brand-500 text-on-brand shadow-sm"
                        : "text-muted hover:bg-muted-surface hover:text-foreground",
                    )}
                  >
                    <Icon className="size-[18px] shrink-0" />
                    <span className="truncate">{t(item.label)}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>
    </aside>
  );
}
