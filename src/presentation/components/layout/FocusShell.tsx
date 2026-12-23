import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";

import { cn } from "@/src/presentation/components/ui/cn";

const WIDTHS = {
  form: "max-w-md",
  default: "max-w-2xl",
  wide: "max-w-5xl",
} as const;

/**
 * Minimal task-focused shell for a single job-to-be-done (customer booking,
 * staff taking an order). Deliberately renders NO global app header, role
 * email/logout, notifications, theme switcher, banners, or bottom tab bars —
 * only an explicit back link to the parent shell, the page title, optional
 * essential actions, and the task content. The route lives in its own route
 * group so it never inherits the main shell chrome in the first place.
 */
export function FocusShell({
  backHref,
  backLabel,
  title,
  subtitle,
  actions,
  width = "default",
  children,
}: {
  /** Explicit parent shell URL (never router.back() — deep links must not trap). */
  backHref: string;
  backLabel: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  width?: keyof typeof WIDTHS;
  children: ReactNode;
}) {
  const widthClass = WIDTHS[width];
  return (
    <div
      className="flex min-h-dvh flex-col bg-background"
      data-testid="focus-shell"
    >
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur print:hidden">
        <div
          className={cn(
            "mx-auto flex w-full items-center gap-3 px-4 py-3",
            widthClass,
          )}
        >
          <Link
            href={backHref}
            data-testid="focus-back-link"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface"
          >
            <ArrowLeft className="size-4" />
            <span className="max-w-28 truncate sm:max-w-none">{backLabel}</span>
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold text-foreground">
              {title}
            </p>
            {subtitle && (
              <p className="truncate text-xs text-muted">{subtitle}</p>
            )}
          </div>
          {actions && (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          )}
        </div>
      </header>
      <main
        className={cn(
          "mx-auto flex w-full flex-1 flex-col gap-4 px-4 pt-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]",
          widthClass,
        )}
      >
        {children}
      </main>
    </div>
  );
}
