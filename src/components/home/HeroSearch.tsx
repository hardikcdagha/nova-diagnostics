"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, MapPin, Search, XCircle } from "lucide-react";
import { getPackageBySlug, packages } from "@/data/packages";
import { tests } from "@/data/tests";
import { servicePincodes, siteConfig } from "@/config/site";
import { cn, getWhatsappUrl } from "@/lib/utils";

type Item = { kind: "test" | "package"; slug: string; name: string; meta: string };

const ITEMS: Item[] = [
  ...tests.filter((t) => !getPackageBySlug(t.slug)).map((t) => ({ kind: "test" as const, slug: t.slug, name: t.name, meta: `${t.category} · ${t.sampleType}` })),
  ...packages.map((p) => ({ kind: "package" as const, slug: p.slug, name: p.name, meta: `Package · ${p.includedTests.length} test groups` })),
];

const POPULAR = ["cbc", "thyroid-profile", "hba1c", "lipid-profile", "vitamin-d"];

/** Hero search: live suggestions over tests and packages, plus quick picks. */
export function HeroSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return ITEMS.filter((i) => `${i.name} ${i.meta}`.toLowerCase().includes(s)).slice(0, 7);
  }, [q]);

  const go = (item: Item) => router.push(item.kind === "test" ? `/tests/${item.slug}/` : `/packages/${item.slug}/`);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (results[active]) go(results[active]);
    else router.push(`/tests/?q=${encodeURIComponent(q.trim())}`);
  };

  const popular = POPULAR.map((slug) => tests.find((t) => t.slug === slug)).filter(Boolean);

  return (
    <div>
      <form onSubmit={submit} role="search" className="relative">
        <label htmlFor="hero-search" className="sr-only">
          Search tests and packages
        </label>
        <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          ref={inputRef}
          id="hero-search"
          type="search"
          value={q}
          autoComplete="off"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Search CBC, thyroid, HbA1c, vitamin D…"
          className="min-h-16 w-full rounded-xl border-[1.5px] border-line-input bg-surface pl-14 pr-32 text-base text-fg shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-fg-subtle focus:border-focus focus:shadow-focus [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          type="submit"
          className="absolute right-2 top-1/2 inline-flex min-h-12 -translate-y-1/2 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-fg-inverse hover:bg-primary-hover"
        >
          Search
        </button>
        {open && results.length > 0 ? (
          <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
            {results.map((r, i) => (
              <li key={`${r.kind}-${r.slug}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={() => go(r)}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex w-full items-center justify-between gap-4 px-5 py-3 text-left", i === active && "bg-surface-muted")}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-fg">{r.name}</span>
                    <span className="block truncate text-sm text-fg-subtle">{r.meta}</span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-accent">{r.kind === "test" ? "Test" : "Package"}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-fg-subtle">Popular:</span>
        {popular.map((t) => (
          <Link
            key={t!.slug}
            href={`/tests/${t!.slug}/`}
            className="rounded-full border border-line-strong bg-surface px-3 py-1 text-sm text-fg-muted transition-colors hover:border-ink-300 hover:text-fg"
          >
            {t!.name}
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Pincode check against the home-collection service area. */
export function PincodeCheck() {
  const [pin, setPin] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const area = checked ? servicePincodes[checked] : undefined;
  const valid = /^\d{6}$/.test(pin);

  return (
    <div className="rounded-xl border border-line bg-canvas p-4">
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) setChecked(pin);
        }}
      >
        <label htmlFor="pincode" className="flex items-center gap-2 text-sm font-medium text-fg">
          <MapPin className="size-4 text-accent" aria-hidden="true" />
          Home collection at your address?
        </label>
        <div className="flex flex-1 gap-2">
          <input
            id="pincode"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, ""));
              setChecked(null);
            }}
            placeholder="Pincode"
            className="tabular h-10 w-28 rounded-md border border-line-input bg-surface px-3 text-[0.9375rem] text-fg outline-none focus:border-focus focus:shadow-focus"
          />
          <button
            type="submit"
            disabled={!valid}
            className="h-10 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted disabled:opacity-50"
          >
            Check
          </button>
        </div>
      </form>
      {checked ? (
        <p role="status" className="mt-3 flex items-start gap-2 text-sm">
          {area ? (
            <>
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span>
                <b className="text-fg">Yes, we collect in {area}.</b>{" "}
                <Link href={`/book/?pincode=${checked}`} className="font-semibold text-accent hover:underline">
                  Book a home visit
                </Link>
              </span>
            </>
          ) : (
            <>
              <XCircle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <span className="text-fg-muted">
                {checked} isn&apos;t in our regular area yet. Visit the lab in Vashi, or{" "}
                <a href={getWhatsappUrl(`Hello Nova Diagnostics, do you collect samples at pincode ${checked}?`)} className="font-semibold text-accent hover:underline">
                  ask us on WhatsApp
                </a>
                .
              </span>
            </>
          )}
        </p>
      ) : (
        <p className="mt-2 text-xs text-fg-subtle">Areas: {siteConfig.serviceAreas.filter((a) => !a.startsWith("Nearby")).join(", ")}.</p>
      )}
    </div>
  );
}
