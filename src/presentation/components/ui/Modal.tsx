"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "./cn";

const SIZES = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
} as const;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Panel width: sm (default), md, or lg for multi-column forms. */
  size?: keyof typeof SIZES;
}

export function Modal({ open, onClose, title, children, footer, size = "sm" }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Lock the background while open. On mobile, leaving <body> scrollable behind a
  // full-screen overlay lets the browser's URL bar show/hide as the page reflows,
  // which resizes the viewport repeatedly and makes the whole screen flicker. The
  // position:fixed technique (not just overflow:hidden) is what holds on iOS Safari.
  useEffect(() => {
    if (!open) return;
    const scrollY = window.scrollY;
    const s = document.body.style;
    const prev = {
      position: s.position,
      top: s.top,
      width: s.width,
      overflow: s.overflow,
    };
    s.position = "fixed";
    s.top = `-${scrollY}px`;
    s.width = "100%";
    s.overflow = "hidden";
    return () => {
      s.position = prev.position;
      s.top = prev.top;
      s.width = prev.width;
      s.overflow = prev.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className={cn(
          "flex max-h-[90dvh] w-full flex-col rounded-2xl bg-card p-5 shadow-xl sm:p-6",
          SIZES[size],
        )}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {title && (
          <h3 className="mb-3 shrink-0 text-lg font-semibold text-foreground">
            {title}
          </h3>
        )}
        <div className="min-h-0 overflow-y-auto text-foreground">{children}</div>
        {footer && (
          <div className="mt-5 flex shrink-0 justify-end gap-2">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
