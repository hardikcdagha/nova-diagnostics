"use client";

import { useEffect } from "react";
import { useFeedback } from "@/components/ds";
import { openPage } from "@/lib/lab/openPage";

const NEW_ORDER = "/admin/lab/register/";

/**
 * Ctrl+N opens a new order from any staff page. On Windows the browser keeps
 * Ctrl+N for its own new window and never passes it to a page, so Alt+N does
 * the same. (On a Mac, Option+N types an accent, so it is left alone.)
 */
export function NewOrderShortcut() {
  const { confirm } = useFeedback();
  useEffect(() => {
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    const onKey = async (e: KeyboardEvent) => {
      if (e.code !== "KeyN" || e.shiftKey || e.metaKey) return;
      if (!(e.ctrlKey && !e.altKey) && !(e.altKey && !e.ctrlKey && !mac)) return;
      e.preventDefault();
      if (e.repeat) return;
      // Already filling in a new order: don't throw it away without asking.
      const typed = ["rg-name", "rg-mobile"].some((id) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim());
      if (typed && !(await confirm({ title: "Start a new order?", description: "This order isn't saved yet. What you've filled in will be cleared.", confirmLabel: "Start a new order", cancelLabel: "Keep filling this one" }))) return;
      openPage(NEW_ORDER);
    };
    // Before the page's own keys, so it works from inside any box.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirm]);
  return null;
}
