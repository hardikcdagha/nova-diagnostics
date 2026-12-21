"use client";

import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useMergeRefs,
  useRole,
  useTypeahead,
} from "@floating-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type Ref } from "react";

// Leave space for the staff header and the sticky Save bar.
const padding = { top: 72, bottom: 88, left: 8, right: 8 };

// Keep keyboard focus on the field even with the menu open. A native popup
// can handle Enter itself before the result form receives Shift+Enter.
export function ResultSelect({
  id,
  label,
  value,
  options,
  onChange,
  onEnter,
  ref,
}: {
  id: string;
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onEnter: (back: boolean) => void;
  ref: Ref<HTMLButtonElement>;
}) {
  const items = ["", ...options.filter((option) => !["", "-", "–", "—"].includes(option.trim()))];
  // Use the catalogue order, excluding the clear action and any legacy value.
  const shortcut = value ? undefined : items[1];
  if (!items.includes(value)) items.push(value);
  const selected = items.indexOf(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const nodes = useRef<Array<HTMLElement | null>>([]);
  const labels = useRef(items);
  useLayoutEffect(() => {
    labels.current = items;
  });
  const {
    refs: { setReference, setFloating },
    floatingStyles,
    isPositioned,
    context,
  } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: "bottom-start",
    strategy: "fixed",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding }),
      shift({ padding }),
      size({
        padding,
        apply({ rects, availableHeight, elements }) {
          Object.assign(elements.floating.style, {
            width: rects.reference.width + "px",
            maxHeight: Math.min(360, availableHeight) + "px",
          });
        },
      }),
    ],
  });
  const button = useMergeRefs([setReference, ref]);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "select" });
  const navigation = useListNavigation(context, {
    listRef: nodes,
    virtual: true,
    activeIndex: active,
    selectedIndex: selected,
    onNavigate: setActive,
  });
  const typeahead = useTypeahead(context, {
    listRef: labels,
    activeIndex: active,
    selectedIndex: selected,
    onMatch: (index) => (open ? setActive(index) : onChange(items[index])),
  });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([dismiss, role, navigation, typeahead]);
  const choose = (option: string) => {
    setOpen(false);
    onChange(option);
  };

  return (
    <>
      <button
        type="button"
        ref={button}
        id={id}
        aria-label={label}
        aria-keyshortcuts={shortcut ? "Shift+Enter" : undefined}
        title={shortcut ? `Shift + Enter selects ${shortcut}` : value}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-line-input bg-surface px-3.5 text-left text-[0.9375rem] text-fg shadow-xs hover:border-ink-500 focus:border-focus focus:shadow-focus focus:outline-none"
        {...getReferenceProps({
          onClick(e) {
            if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus({ preventScroll: true });
            setOpen(!open);
          },
          onBlur: () => setOpen(false),
          onKeyDown(e) {
            if (e.nativeEvent.isComposing || (e.key !== "Enter" && !(open && e.key === " "))) return;
            e.preventDefault();
            if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === "Enter" && e.shiftKey && shortcut) {
              choose(shortcut);
              onEnter(false);
            } else if (open) {
              if (!e.shiftKey && active != null) choose(items[active]);
              else setOpen(false);
            } else {
              onEnter(e.shiftKey);
            }
          },
        })}
      >
        <span>{value || "-"}</span>
        <ChevronDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      </button>
      {open && (
        <div
          ref={setFloating}
          style={{ ...floatingStyles, visibility: isPositioned ? "visible" : "hidden" }}
          className="fixed z-50 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-lg"
          {...getFloatingProps({ "aria-label": label, onMouseDown: (e) => e.preventDefault() })}
        >
          {items.map((option, i) => (
            <div
              key={option}
              ref={(node) => {
                nodes.current[i] = node;
              }}
              className={`flex min-h-9 cursor-pointer items-center justify-between gap-1 rounded px-2 py-1.5 text-sm text-fg ${active === i ? "bg-teal-50" : ""}`}
              {...getItemProps({ active: active === i, selected: selected === i, onClick: () => choose(option) })}
            >
              {option || "-"}
              {option === shortcut && (
                <kbd aria-hidden className="text-xs text-fg-subtle">
                  Shift ↵
                </kbd>
              )}
              {selected === i && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
