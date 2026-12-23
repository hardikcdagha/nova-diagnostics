"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { Input } from "@/components/ds";
import { groupDigits, ungroupDigits } from "@/lib/lab/logic";

/** Counts that run into lakhs, by parameter code. */
export const COUNTS_WITH_COMMAS = new Set(["PLT"]);

/**
 * A number box that shows Indian commas while you type (2,00,000). The commas are only on screen:
 * `value` and `onValue` carry the plain digits, so what is saved is the same as without them.
 */
export function CountInput({ value, onValue, onKeyDown, ...rest }: Omit<ComponentProps<typeof Input>, "value" | "onChange"> & { value: string; onValue: (plain: string) => void }) {
  // Where the cursor goes once the commas have moved: after this many characters that aren't commas.
  const caret = useRef<{ el: HTMLInputElement; after: number } | null>(null);
  const [, redraw] = useState(0);

  useLayoutEffect(() => {
    const at = caret.current;
    if (!at) return;
    caret.current = null;
    let i = 0;
    for (let n = 0; i < at.el.value.length && n < at.after; i++) if (at.el.value[i] !== ",") n++;
    at.el.setSelectionRange(i, i);
  });

  return (
    <Input
      {...rest}
      value={groupDigits(value)}
      onKeyDown={(e) => {
        // Deleting at a comma takes the digit beyond it; the comma alone would only come back.
        const el = e.currentTarget, at = el.selectionStart;
        if (at != null && at === el.selectionEnd) {
          if (e.key === "Backspace" && el.value[at - 1] === ",") el.setSelectionRange(at - 1, at - 1);
          else if (e.key === "Delete" && el.value[at] === ",") el.setSelectionRange(at + 1, at + 1);
        }
        onKeyDown?.(e);
      }}
      onChange={(e) => {
        const el = e.target;
        caret.current = { el, after: el.value.slice(0, el.selectionStart ?? el.value.length).replace(/,/g, "").length };
        redraw((n) => n + 1);
        onValue(ungroupDigits(el.value));
      }}
    />
  );
}
