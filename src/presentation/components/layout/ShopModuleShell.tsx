import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

/**
 * Reusable app shell for a shop module. Rendered inside the main shop layout
 * (so auth, billing banners and the global app header are inherited), but fills
 * the remaining viewport height so the module owns its own navigation and each
 * view scrolls only its inner list regions — never the page itself.
 *
 * The shop layout detects `[data-shop-module-fill]` and locks its frame to
 * 100dvh (see public/styles/index.css).
 */
export function ShopModuleShell({
  backHref,
  backLabel,
  title,
  subtitle,
  actions,
  nav,
  children,
}: {
  backHref: string;
  backLabel: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  nav?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      data-testid="shop-module-shell"
      data-shop-module-fill
      className="flex min-h-0 w-full flex-1 flex-col overflow-hidden"
    >
      <header className="shrink-0 border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4">
          <Link
            href={backHref}
            data-testid="module-back-link"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface sm:px-3"
          >
            <ArrowLeft className="size-4" />
            <span className="whitespace-nowrap">{backLabel}</span>
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-foreground sm:text-base">
              {title}
            </p>
            {subtitle && (
              <p className="hidden truncate text-xs text-muted sm:block">
                {subtitle}
              </p>
            )}
          </div>
          {nav}
          {actions && (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          )}
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 overflow-hidden px-3 pb-[calc(env(safe-area-inset-bottom)+4.75rem)] pt-3 sm:px-4 sm:pb-4">
        {children}
      </div>
    </div>
  );
}
