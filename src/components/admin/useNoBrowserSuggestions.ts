"use client";

import { useEffect } from "react";

/**
 * Only fields with no type attribute are turned into search boxes. React
 * writes an explicit type (email, tel, text...) back onto the field on every
 * keystroke; switching it away each time resets the cursor to the start, so
 * text came out backwards ("nova" -> "aavvon"). Those fields only get
 * autocomplete="off".
 */
const TYPING_TYPES = new Set([""]);

/**
 * Stops the browser offering saved names, emails, phone numbers and
 * addresses on staff forms, where they cover the app's own suggestions and
 * fill in the wrong person. Chrome ignores autocomplete="off" on fields it
 * recognises (name, email, phone, address) but never autofills a search box,
 * so typing fields become search boxes; they look and behave the same.
 * A field that names a real autocomplete purpose (for example
 * "current-password") keeps it. Applies to fields added later too.
 */
export function useNoBrowserSuggestions(el: HTMLElement | null) {
  useEffect(() => {
    if (!el) return;
    const fix = (input: HTMLInputElement) => {
      const ac = input.getAttribute("autocomplete");
      if (ac && ac !== "off") return;
      if (input.dataset.allowAutofill !== undefined) return;
      if (ac !== "off") input.setAttribute("autocomplete", "off");
      if (!TYPING_TYPES.has((input.getAttribute("type") ?? "").toLowerCase())) return;
      input.setAttribute("type", "search");
    };
    const scan = (node: ParentNode) => node.querySelectorAll("input").forEach(fix);
    scan(el);
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        r.addedNodes.forEach((n) => {
          if (n instanceof HTMLInputElement) fix(n);
          else if (n instanceof HTMLElement) scan(n);
        });
        if (r.type === "attributes" && r.target instanceof HTMLInputElement) fix(r.target);
      }
    });
    observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["type"] });
    return () => observer.disconnect();
  }, [el]);
}
