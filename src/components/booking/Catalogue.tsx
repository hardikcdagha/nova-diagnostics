"use client";

import { useEffect, useMemo, useState } from "react";
import { usePackageOffer } from "../PackagePrice";
import { tests } from "@/data/tests";
import { packages } from "@/data/packages";
import { detailByCode, inr, slugFor, type Rate } from "@/lib/booking";

const packageSlugs = new Set(packages.map(p => p.slug));
const detailSlugs = new Set(Object.values(detailByCode));

export function useBookingCatalogue() {
  const offerActive = usePackageOffer();
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  function refresh() {
    setRates(null);
    setError(false);
    setRevision(v => v + 1);
  }
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    void (async () => {
      try {
        const { patientSupabase } = await import("@/lib/supabase/patientClient");
        const { data, error } = await patientSupabase.from("booking_catalogue")
          .select("code,name,category,sample_type,price_inr").order("name").abortSignal(controller.signal);
        if (error || !data?.length) throw new Error("Rates unavailable");
        if (live) setRates(data.filter(row => Number(row.price_inr) > 0));
      } catch {
        if (live) setError(true);
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => { live = false; clearTimeout(timer); controller.abort(); };
  }, [revision]);

  const catalogue = useMemo(() => {
    const prices = new Map((rates ?? []).map(rate => [slugFor(rate.code), rate]));
    if (offerActive !== null) {
      for (const p of packages) {
        prices.set(p.slug, { code: p.code, name: p.name, category: "Packages", sample_type: null,
          price_inr: offerActive ? p.christmasPrice : p.packagePrice });
      }
    }
    const entries = [
      ...tests.map(t => ({ ...t, detail: true })),
      ...(rates ?? []).filter(r => !detailByCode[r.code]).map(r => ({
        name: r.name, slug: slugFor(r.code), category: r.category || "Other tests",
        description: r.code, sampleType: r.sample_type || "Ask the lab", detail: false,
        fasting: "Confirm preparation",
      })),
    ];
    const items = [
      ...entries.filter(t => !packageSlugs.has(t.slug)).map(t => ({
        slug: t.slug, name: t.name, kind: "test" as const, fasting: t.fasting,
        meta: [t.category, t.sampleType].join(" · "), rate: prices.get(t.slug),
      })),
      ...packages.map(p => ({ slug: p.slug, name: p.name, kind: "package" as const,
        fasting: p.fasting, meta: p.includedTests.length + " test groups", rate: prices.get(p.slug) })),
    ];
    return { prices, entries, items, bySlug: new Map(items.map(item => [item.slug, item])) };
  }, [rates, offerActive]);

  return { ...catalogue, ready: rates !== null, error, refresh };
}

export function rateRequired(slug: string) {
  return detailSlugs.has(slug) || slug.startsWith("lab-");
}

export function TestPrice({ slug }: { slug: string }) {
  const { prices, error, ready, refresh } = useBookingCatalogue();
  const rate = prices.get(slug);
  return <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
    <span className="text-sm text-fg-muted">Test price</span>
    {error ? <button className="text-accent underline" onClick={refresh}>Retry prices</button>
      : <strong className="text-xl tabular-nums">{rate ? inr(rate.price_inr) : !ready ? "Checking…" : "Confirm with Nova"}</strong>}
  </div>;
}
