"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type Ref } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Input } from "./Field";

type Props = Omit<ComponentProps<"input">, "value" | "onChange" | "ref"> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Offered in this order; the ones starting with what's typed are shown. */
  suggestions: string[];
  ref?: Ref<HTMLInputElement>;
};

const key = (s: string) => s.trim().toLowerCase();

/** Suggestions starting with the typed text (ignoring case): an exact match first, then in list order. */
function matching(list: string[], typed: string) {
  const t = key(typed);
  if (!t) return list;
  const hits = list.filter((x) => key(x).startsWith(t));
  return [...hits.filter((x) => key(x) === t), ...hits.filter((x) => key(x) !== t)];
}

/**
 * Free-text input that suggests values as you type (ARIA combobox with a
 * listbox). The best match is highlighted: Enter or Tab fills it, a click or
 * tap picks any, Esc keeps exactly what was typed. Nothing is forced: any
 * text can be entered. The caller's onKeyDown still runs after a pick, so an
 * Enter that moves to the next field keeps doing that.
 */
export function SuggestInput({ value, onValueChange, suggestions, ref, onKeyDown, onBlur, onClick, className, ...rest }: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<CSSProperties | null>(null);

  const shown = useMemo(() => {
    const m = matching(suggestions, value);
    // Nothing to offer when the only match is already exactly what's typed.
    return m.length === 1 && m[0] === value.trim() ? [] : m;
  }, [suggestions, value]);
  const expanded = open && shown.length > 0 && !rest.disabled;
  const current = expanded && active >= 0 && active < shown.length ? active : -1;
  const optionId = (i: number) => `${listId}-o${i}`;

  const pick = (v: string) => {
    onValueChange(v);
    setOpen(false);
    setActive(-1);
  };

  // The table around the input scrolls sideways, so the list floats above the page instead of being clipped.
  useLayoutEffect(() => {
    if (!expanded) return;
    const place = () => {
      const r = input.current?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom;
      const up = below < 220 && r.top > below;
      setBox({
        position: "fixed",
        left: r.left,
        width: Math.max(r.width, 220),
        ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
        maxHeight: Math.max(120, Math.min(260, (up ? r.top : below) - 16)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [expanded]);

  useEffect(() => {
    if (current >= 0) document.getElementById(optionId(current))?.scrollIntoView({ block: "nearest" });
    // optionId only depends on listId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = shown.length;
      if (!n) return;
      if (!expanded) {
        setOpen(true);
        setActive(e.key === "ArrowDown" ? 0 : n - 1);
      } else {
        setActive(e.key === "ArrowDown" ? (current + 1) % n : current <= 0 ? n - 1 : current - 1);
      }
      return;
    }
    if (e.key === "Escape" && expanded) {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && current >= 0) pick(shown[current]);
    else if (e.key === "Enter" || e.key === "Tab") setOpen(false);
    onKeyDown?.(e);
  };

  const len = value.trim().length;
  return (
    <>
      <Input
        {...rest}
        ref={(el: HTMLInputElement | null) => {
          input.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={current >= 0 ? optionId(current) : undefined}
        autoComplete="off"
        autoCapitalize="sentences"
        value={value}
        className={className}
        onChange={(e) => {
          onValueChange(e.target.value);
          setOpen(true);
          setActive(e.target.value.trim() ? 0 : -1);
        }}
        onKeyDown={keyDown}
        onClick={(e) => {
          // A tap shows the list (all of it when empty), handy on a tablet. Nothing is highlighted until typing.
          if (!open) {
            setOpen(true);
            setActive(value.trim() ? 0 : -1);
          }
          onClick?.(e);
        }}
        onBlur={(e) => {
          setOpen(false);
          onBlur?.(e);
        }}
      />
      {expanded && box
        ? createPortal(
            <div style={box} className="z-50 flex flex-col overflow-hidden rounded-md border border-line bg-surface shadow-lg">
              <ul id={listId} role="listbox" aria-label={rest["aria-label"] ? `${rest["aria-label"]} suggestions` : "Suggestions"} className="min-h-0 flex-1 overflow-y-auto py-1">
                {shown.map((o, i) => (
                  <li
                    key={o}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === current}
                    // Keep focus in the input so the pick lands and typing can continue.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => i !== current && setActive(i)}
                    onClick={() => pick(o)}
                    className={cn("flex min-h-11 cursor-pointer items-center px-3.5 text-[0.9375rem] text-fg", i === current ? "bg-accent-soft" : "hover:bg-surface-muted")}
                  >
                    {len && key(o).startsWith(key(value)) ? (
                      <span>
                        <b className="font-semibold">{o.slice(0, len)}</b>
                        {o.slice(len)}
                      </span>
                    ) : (
                      o
                    )}
                  </li>
                ))}
              </ul>
              <p aria-hidden="true" className="border-t border-line px-3.5 py-1.5 text-[11px] text-fg-subtle">
                Enter or Tab to fill · Esc keeps your text
              </p>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
