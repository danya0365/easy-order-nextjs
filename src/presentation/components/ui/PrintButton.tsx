"use client";

import { Printer } from "lucide-react";

/** Small print trigger for server-rendered printable views (receipt, Z-report). */
export function PrintButton({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-sm font-medium text-foreground transition hover:bg-muted-surface print:hidden"
      }
    >
      <Printer className="size-4" />
      {label}
    </button>
  );
}
