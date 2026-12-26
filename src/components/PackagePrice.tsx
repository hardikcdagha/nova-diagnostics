"use client";

import { useSyncExternalStore } from "react";
import type { HealthPackage } from "@/data/packages";
import { inr } from "@/lib/booking";

// The site is statically exported. Use the lab's midnight, even on a tab left open abroad.
const regularFrom = Date.parse("2027-01-04T00:00:00+05:30");
const isChristmas = () => Date.now() < regularFrom;
const staticSnapshot = () => null;

function subscribe(refresh: () => void) {
  let timer: number | undefined;
  function check() {
    window.clearTimeout(timer);
    const remaining = regularFrom - Date.now();
    if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    refresh();
  }
  check();
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
  };
}

export function PackagePrice({ healthPackage, compact = false }: {
  healthPackage: HealthPackage;
  compact?: boolean;
}) {
  const christmas = useSyncExternalStore(subscribe, isChristmas, staticSnapshot);
  const { actualPrice, christmasPrice, packagePrice } = healthPackage;

  return (
    <div className={compact ? "package-price compact" : "package-price"}>
      <div>
        <del><span className="sr-only">Actual price </span>{inr(actualPrice)}</del>
        {christmas !== null && <strong>{inr(christmas ? christmasPrice : packagePrice)}</strong>}
      </div>
      {christmas !== null && (
        <small>{christmas ? "Christmas discount · through 3 Jan" : "Package price"}</small>
      )}
      <noscript>
        {inr(christmasPrice)} through 3 Jan 2027 · {inr(packagePrice)} from 4 Jan 2027
      </noscript>
    </div>
  );
}
