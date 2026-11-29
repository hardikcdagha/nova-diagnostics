"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import type { LabTest } from "@/data/tests";

/** Instant test finder. Shows popular tests until the patient types. */
export function TestSearch({ tests, popular }: { tests: LabTest[]; popular?: string[] }) {
  const [query, setQuery] = useState("");
  const inputId = useId();

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      if (popular?.length) {
        const bySlug = new Map(tests.map((t) => [t.slug, t]));
        return popular.map((slug) => bySlug.get(slug)).filter((t): t is LabTest => Boolean(t)).slice(0, 6);
      }
      return tests.slice(0, 6);
    }
    return tests
      .filter((t) => `${t.name} ${t.category} ${t.description}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, tests, popular]);

  return (
    <div>
      <label htmlFor={inputId} className="sr-only">
        Search tests
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          className="min-h-16 w-full rounded-lg border border-line-strong bg-surface pl-14 pr-5 text-base text-fg shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-fg-subtle hover:border-ink-300 focus:border-focus focus:shadow-focus"
          placeholder="Search CBC, thyroid, vitamin D, HbA1c…"
        />
      </div>

      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.12em] text-fg-subtle" aria-live="polite">
        {query.trim() ? (results.length ? `${results.length} matching tests` : "No matching tests") : "Popular tests"}
      </p>

      {results.length ? (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((test) => (
            <li key={test.slug}>
              <Link
                href={`/tests/${test.slug}`}
                className="group flex h-full items-start justify-between gap-4 rounded-md border border-line bg-surface p-4 transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{test.name}</span>
                  <span className="mt-1 block text-sm text-fg-subtle">
                    {test.sampleType} · {test.fasting === "No" ? "No fasting" : `Fasting: ${test.fasting}`}
                  </span>
                </span>
                <ArrowUpRight
                  className="mt-0.5 size-4 shrink-0 text-fg-subtle transition-colors group-hover:text-accent"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-md border border-dashed border-line-strong bg-surface p-5 text-sm leading-6 text-fg-muted">
          Can&apos;t find your test? Upload your prescription or WhatsApp the test name and the team will help.
        </p>
      )}

      <Link
        href="/tests"
        className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-accent hover:text-accent-hover"
      >
        Browse all tests
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
