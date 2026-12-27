"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { isChristmas, mountChristmas } from "@/lib/christmas.mjs";

export function Christmas() {
  const controls = useRef<HTMLSpanElement>(null);
  const path = usePathname();
  const home = path === "/";
  const rates = path === "/rates/" || path === "/rates";

  useEffect(() => {
    if (rates || !isChristmas()) return;
    return mountChristmas(controls.current, home ? document.querySelector("[data-christmas-offer]") : null);
  }, [home, rates]);

  return <span ref={controls} className="empty:hidden" />;
}
