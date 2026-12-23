import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

/**
 * Reusable shell chrome for a shop module (rendered inside the main shop
 * layout, so auth, banners, header, and max-width/padding are inherited).
 * Provides the module identity, a back link to the main shop shell, optional
 * actions, and a slot for the module's own navigation.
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
    <div className="flex flex-col gap-4" data-testid="shop-module-shell">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={backHref}
            data-testid="module-back-link"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <ArrowLeft className="size-4" />
            {backLabel}
          </Link>
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-foreground">
              {title}
            </p>
            {subtitle && (
              <p className="truncate text-xs text-muted">{subtitle}</p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </header>
      {nav}
      <div>{children}</div>
    </div>
  );
}
