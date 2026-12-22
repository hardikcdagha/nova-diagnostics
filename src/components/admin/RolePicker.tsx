"use client";

/**
 * Role picker for the Users screen, in the same style as the "Referred by"
 * picker: a button showing the current role, opening a list where each role
 * has an icon, a name, a one-line description and a tick when chosen. The
 * list is positioned on screen (not inside the table), so it is never cut off.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, ShieldCheck, Stethoscope, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

export type Role = "admin" | "doctor" | "staff";

export const ROLE_OPTIONS: Array<{ value: Role; label: string; hint: string; icon: typeof ShieldCheck }> = [
  { value: "staff", label: "Staff", hint: "Everything except Users, Activity and Security", icon: UserRound },
  { value: "doctor", label: "Doctor", hint: "Same as Staff", icon: Stethoscope },
  { value: "admin", label: "Admin", hint: "Everything, including Users, Activity and Security", icon: ShieldCheck },
];

/** A panel anchored under a button, kept on screen; closes on outside click, Escape, scroll or resize. */
export function useAnchoredPanel(width: number) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = r.bottom + 4;
    const panelH = panel.current?.offsetHeight ?? 0;
    const top = below + panelH > window.innerHeight - 8 && r.top - panelH - 4 > 8 ? r.top - panelH - 4 : below;
    setPos({ top, left });
  }, [width]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        anchor.current?.focus();
      }
    };
    document.addEventListener("keydown", esc);
    document.addEventListener("mousedown", outside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("keydown", esc);
      document.removeEventListener("mousedown", outside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return { open, setOpen, anchor, panel, style: pos ? { top: pos.top, left: pos.left, width } : { visibility: "hidden" as const, width } };
}

export function OptionIcon({ role, children }: { role?: Role; children?: ReactNode }) {
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", role === "admin" || role === "doctor" ? "bg-teal-50 text-accent" : "bg-surface-muted text-fg-subtle")}>{children}</span>
  );
}

export function RolePicker({
  value,
  onChange,
  disabled,
  label,
  id,
  block,
}: {
  value: Role;
  onChange: (r: Role) => void;
  disabled?: boolean;
  label: string;
  id?: string;
  /** Full-width, form-height trigger (as in "Referred by") instead of the compact table one. */
  block?: boolean;
}) {
  const { open, setOpen, anchor, panel, style } = useAnchoredPanel(block ? 360 : 320);
  const [active, setActive] = useState(0);
  const listId = useId();
  const current = ROLE_OPTIONS.find((o) => o.value === value) ?? ROLE_OPTIONS[0];
  const CurrentIcon = current.icon;

  const choose = (r: Role) => {
    setOpen(false);
    anchor.current?.focus();
    if (r !== value) onChange(r);
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          setActive(Math.max(0, ROLE_OPTIONS.findIndex((o) => o.value === value)));
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setActive(Math.max(0, ROLE_OPTIONS.findIndex((o) => o.value === value)));
            setOpen(true);
          } else if (open) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, ROLE_OPTIONS.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(ROLE_OPTIONS[active].value);
            } else if (e.key === "Escape") {
              e.preventDefault();
              setOpen(false);
            }
          }
        }}
        id={id}
        className={cn(
          "flex items-center rounded-md border border-line-input bg-surface text-left text-sm text-fg shadow-xs outline-none transition-[border-color,box-shadow] hover:border-line-strong focus-visible:border-focus focus-visible:shadow-focus disabled:cursor-default disabled:bg-surface-muted disabled:text-fg-muted disabled:hover:border-line-input",
          block ? "h-10 w-full gap-2.5 px-3" : "h-9 w-36 gap-2 px-2.5",
        )}
      >
        <CurrentIcon className={cn("size-4 shrink-0", value === "staff" ? "text-fg-subtle" : "text-accent")} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium">{current.label}</span>
        {!disabled ? <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" /> : null}
      </button>

      {open ? (
        <div ref={panel} style={style} className="fixed z-50 overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
          <ul id={listId} role="listbox" aria-label={label} className="p-1">
            {ROLE_OPTIONS.map((o, i) => {
              const Icon = o.icon;
              const sel = o.value === value;
              return (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={sel}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o.value)}
                  className={cn("flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm", active === i && "bg-surface-muted")}
                >
                  <OptionIcon role={o.value}>
                    <Icon className="size-4" aria-hidden="true" />
                  </OptionIcon>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-fg">{o.label}</span>
                    <span className="block text-xs text-fg-subtle">{o.hint}</span>
                  </span>
                  {sel ? <Check className="size-4 shrink-0 text-accent" aria-hidden="true" /> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </>
  );
}
