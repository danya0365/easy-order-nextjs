"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { MoreHorizontal } from "lucide-react";

import { cn } from "@/src/presentation/components/ui/cn";
import { isShopModulePath } from "@/src/presentation/lib/shop-modules";
import {
  matchActiveAppHref,
  resolveAppNav,
  type AppNavItem,
  type AppNavKey,
  type AppNavOptions,
} from "@/src/presentation/components/layout/app-nav";

/** Up to this many links render as plain tabs; beyond it, the overflow folds into the "more" sheet. */
const MORE_THRESHOLD = 5;

const TAB_CLASS =
  "flex h-16 w-full flex-col items-center justify-center gap-0.5 px-1 text-center text-[10px] font-medium leading-tight transition";

/**
 * Bottom navigation for authenticated shells (shop / admin / staff) on small
 * screens. Hidden at `lg+`, where `AppSidebar` takes over. Shows the first few
 * links as tabs; any extras collapse into a slide-up "more" sheet.
 */
export function AppTabBar({
  nav,
  ...options
}: {
  nav: AppNavKey;
} & AppNavOptions) {
  const t = useTranslations("layout");
  const links = resolveAppNav(nav, options);
  const pathname = usePathname() ?? "";
  const inModuleShell = nav === "shop" && isShopModulePath(pathname);
  const [moreOpen, setMoreOpen] = useState(false);

  const activeHref = matchActiveAppHref(pathname, links);
  const hasMore = links.length > MORE_THRESHOLD;
  const primary = hasMore ? links.slice(0, 4) : links;
  const overflow = hasMore ? links.slice(4) : [];
  const moreActive = overflow.some((l) => l.href === activeHref);

  // Close the sheet on Escape.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  // Module shells (e.g. /shop/rental/*) render their own nav + back link.
  if (inModuleShell) return null;

  return (
    <>
      {hasMore && (
        <MoreSheet
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          items={overflow}
          activeHref={activeHref}
        />
      )}

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur print:hidden lg:hidden">
        <ul className="mx-auto flex max-w-2xl items-stretch pb-[env(safe-area-inset-bottom)]">
          {primary.map((link) => {
            const Icon = link.icon;
            const isActive = link.href === activeHref;
            return (
              <li key={link.href} className="flex-1">
                <Link
                  href={link.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    TAB_CLASS,
                    isActive
                      ? "text-brand-600"
                      : "text-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-5 shrink-0" />
                  <span className="line-clamp-2">{t(link.label)}</span>
                </Link>
              </li>
            );
          })}

          {hasMore && (
            <li className="flex-1">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-expanded={moreOpen}
                className={cn(
                  TAB_CLASS,
                  moreActive || moreOpen
                    ? "text-brand-600"
                    : "text-muted hover:text-foreground",
                )}
              >
                <MoreHorizontal className="size-5 shrink-0" />
                {t("navMore")}
              </button>
            </li>
          )}
        </ul>
      </nav>
    </>
  );
}

function MoreSheet({
  open,
  onClose,
  items,
  activeHref,
}: {
  open: boolean;
  onClose: () => void;
  items: AppNavItem[];
  activeHref: string | null;
}) {
  const t = useTranslations("layout");
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 print:hidden lg:hidden",
        open ? "pointer-events-auto" : "pointer-events-none",
      )}
      aria-hidden={!open}
    >
      {/* Scrim */}
      <div
        onClick={onClose}
        className={cn(
          "absolute inset-0 bg-black/30 transition-opacity duration-200",
          open ? "opacity-100" : "opacity-0",
        )}
      />
      {/* Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("moreMenuAria")}
        className={cn(
          "absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-border bg-card shadow-lg transition-transform duration-200 ease-out",
          open ? "translate-y-0" : "translate-y-full",
        )}
      >
        <div className="mx-auto max-w-md px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted-surface" />
          <p className="mb-2 px-1 text-xs font-medium text-muted">{t("navMore")}</p>
          <ul className="flex flex-col">
            {items.map((item) => {
              const Icon = item.icon;
              const isActive = item.href === activeHref;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onClose}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition",
                      isActive
                        ? "bg-brand-50 text-brand-700"
                        : "text-foreground hover:bg-muted-surface",
                    )}
                  >
                    <Icon className="size-5 shrink-0" />
                    {t(item.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
