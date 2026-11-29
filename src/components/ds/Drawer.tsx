"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Side panel for record details. Full screen on phones, a right-hand panel on
 * larger screens. Closes with Escape or the backdrop; focus moves into it.
 */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  footer,
  children,
  width = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  width?: "md" | "lg";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        onClose();
        return;
      }
      // Keep keyboard focus inside the panel while it is open.
      if (e.key === "Tab" && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === panelRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        } else if (!panelRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      lastFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close panel"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 hidden bg-ink-950/30 animate-fade-in sm:block"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        tabIndex={-1}
        className={cn(
          "absolute inset-y-0 right-0 flex w-full flex-col bg-surface shadow-lg outline-none animate-fade-in sm:border-l sm:border-line",
          width === "lg" ? "sm:w-[40rem]" : "sm:w-[30rem]",
        )}
      >
        <div className="flex items-start gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="drawer-title" className="truncate text-lg font-semibold text-fg">
                {title}
              </h2>
              {badge}
            </div>
            {subtitle ? <div className="mt-0.5 text-sm text-fg-subtle">{subtitle}</div> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 grid size-10 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
        {footer ? <div className="border-t border-line bg-surface-muted/50 px-5 py-3 sm:px-6">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Segmented tabs for switching list views (Open / Done / All). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string; count?: number }>;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-md border border-line bg-surface-muted p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex min-h-9 items-center gap-2 rounded-sm px-3 text-sm font-medium transition-colors",
              active ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg",
            )}
          >
            {o.label}
            {o.count !== undefined ? (
              <span className={cn("tabular text-xs", active ? "text-fg-subtle" : "text-fg-subtle/80")}>{o.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Label / value rows for detail panels. */
export function DetailList({ items }: { items: Array<{ label: string; value: ReactNode } | null | false> }) {
  return (
    <dl className="divide-y divide-line rounded-md border border-line">
      {items.filter(Boolean).map((item) => {
        const { label, value } = item as { label: string; value: ReactNode };
        return (
          <div key={label} className="grid grid-cols-[7.5rem_1fr] gap-3 px-4 py-2.5 text-sm">
            <dt className="text-fg-subtle">{label}</dt>
            <dd className="min-w-0 break-words text-fg">{value}</dd>
          </div>
        );
      })}
    </dl>
  );
}
