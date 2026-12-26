"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { isChristmas, mountChristmas } from "@/lib/christmas.mjs";

export function Christmas() {
  const controls = useRef<HTMLSpanElement>(null);
  const home = usePathname() === "/";

  useEffect(() => {
    if (!isChristmas()) return;
    return mountChristmas(controls.current, home ? document.querySelector("[data-christmas-offer]") : null);
  }, [home]);

  return <span ref={controls} className="empty:hidden" />;
}
