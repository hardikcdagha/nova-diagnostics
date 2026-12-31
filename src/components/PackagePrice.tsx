"use client";

import { useSyncExternalStore } from "react";
import type { HealthPackage } from "@/data/packages";
import { inr } from "@/lib/booking";
import { isChristmas, subscribe } from "@/lib/christmas.mjs";

const staticSnapshot = () => null;

export function usePackageOffer() {
  return useSyncExternalStore(subscribe, isChristmas, staticSnapshot);
}

export function PackagePrice({ healthPackage, compact = false }: {
  healthPackage: HealthPackage;
  compact?: boolean;
}) {
  const christmas = usePackageOffer();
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
