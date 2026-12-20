"use client";

import { autoUpdate, flip, offset, shift, size, useClick, useDismiss, useFloating, useInteractions, useListNavigation, useRole, useTypeahead } from "@floating-ui/react";
import { Check, ChevronDown } from "lucide-react";
import { useRef, useState, type AriaAttributes } from "react";

type Option = string | { label: string; value: string };
type Props = AriaAttributes & {
  id: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
};

export function PatientSelect({ id, value, onChange, options, placeholder = "Choose", clearable, ...aria }: Props) {
  const items = options.map(item => typeof item === "string" ? { value: item, label: item } : item);
  if (clearable && value) items.unshift({ label: "Clear selection", value: "" });
  const selected = items.findIndex(o => o.value === value);
  const [active, setActive] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const nodes = useRef<Array<HTMLElement | null>>([]);
  const labels = useRef<Array<string | null>>([]);
  const { refs: { setReference, setFloating, domReference }, floatingStyles, context } = useFloating({
    open, onOpenChange: setOpen, placement: "bottom-start", strategy: "fixed",
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12 }), size({
      padding: 12,
      apply({ rects, availableHeight, elements }) {
        Object.assign(elements.floating.style, {
          width: rects.reference.width + "px",
          maxHeight: Math.min(480, availableHeight) + "px",
        });
      },
    })],
  });
  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "select" });
  const navigation = useListNavigation(context, {
    listRef: nodes, activeIndex: active, onNavigate: setActive,
    selectedIndex: selected < 0 ? null : selected, loop: true, virtual: true,
  });
  const typeahead = useTypeahead(context, { listRef: labels, activeIndex: active, onMatch: setActive });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([click, dismiss, role, navigation, typeahead]);

  function choose(index: number) {
    setOpen(false);
    onChange(items[index].value);
    if (domReference.current instanceof HTMLElement) domReference.current.focus({ preventScroll: true });
  }

  return (
    <>
      <button type="button" className="nova-picker" data-state={open ? "open" : "closed"} ref={setReference}
        {...getReferenceProps({
          id, ...aria,
          onBlur: () => setOpen(false),
          onKeyDown(event) {
            if (open && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              if (active != null) choose(active);
              else setOpen(false);
            }
          },
        })}>
        <span>{items[selected]?.label ?? placeholder}</span>
        <ChevronDown size={19} aria-hidden />
      </button>
      {open && (
        <div ref={setFloating} style={floatingStyles} className="nova-options"
          {...getFloatingProps({ "aria-labelledby": id, onMouseDown: e => e.preventDefault() })}>
          {items.map((item, i) => (
            <div key={item.value} className="nova-option" data-state={i === selected ? "checked" : undefined}
              data-highlighted={active === i || undefined}
              ref={node => { nodes.current[i] = node; labels.current[i] = node ? item.label : null; }}
              {...getItemProps({ active: i === active, selected: i === selected, onClick: () => choose(i) })}>
              {item.label}
              {i === selected && <Check size={17} aria-hidden />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
