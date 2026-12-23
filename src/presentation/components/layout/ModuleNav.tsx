"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  Gamepad2,
  LayoutGrid,
  Settings,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/src/presentation/components/ui/cn";

const ICONS = {
  board: Gamepad2,
  bookings: CalendarDays,
  resources: SlidersHorizontal,
  settings: Settings,
  generic: LayoutGrid,
} satisfies Record<string, LucideIcon>;

export type ModuleNavIcon = keyof typeof ICONS;

export interface ModuleNavItem {
  href: string;
  label: string;
  icon: ModuleNavIcon;
}

/** Longest-prefix match so `/shop/rental/bookings` wins over `/shop/rental`. */
function matchActiveHref(
  pathname: string,
  items: ModuleNavItem[],
): string | null {
  let best: string | null = null;
  let bestLen = -1;
  for (const item of items) {
    const isMatch =
      item.href === pathname || pathname.startsWith(item.href + "/");
    if (isMatch && item.href.length > bestLen) {
      best = item.href;
      bestLen = item.href.length;
    }
  }
  return best;
}

/**
 * Navigation for a module shell: inline pill tabs on `sm+`, fixed bottom tab
 * bar on mobile (same thumb-reach pattern as the shop shell). Labels are
 * translated on the server and passed in, so this component stays generic.
 */
export function ModuleNav({
  items,
  ariaLabel,
}: {
  items: ModuleNavItem[];
  ariaLabel: string;
}) {
  const pathname = usePathname();
  const activeHref = matchActiveHref(pathname, items);

  return (
    <>
      <nav
        aria-label={ariaLabel}
        data-testid="module-nav-desktop"
        className="hidden min-w-0 items-center gap-1 overflow-x-auto rounded-full border border-border bg-card p-1 sm:flex"
      >
        {items.map((item) => {
          const Icon = ICONS[item.icon] ?? ICONS.generic;
          const isActive = item.href === activeHref;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition",
                isActive
                  ? "bg-brand-500 text-on-brand"
                  : "text-muted hover:bg-muted-surface hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <nav
        aria-label={ariaLabel}
        data-testid="module-nav-mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur sm:hidden print:hidden"
      >
        <ul className="mx-auto flex max-w-2xl items-stretch pb-[env(safe-area-inset-bottom)]">
          {items.map((item) => {
            const Icon = ICONS[item.icon] ?? ICONS.generic;
            const isActive = item.href === activeHref;
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-16 w-full flex-col items-center justify-center gap-0.5 px-1 text-center text-[10px] font-medium leading-tight transition",
                    isActive
                      ? "text-brand-600"
                      : "text-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-5 shrink-0" />
                  <span className="line-clamp-2">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
