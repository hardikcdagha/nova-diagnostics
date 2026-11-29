"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ds";
import { TestCard } from "@/components/TestCard";
import { type LabTest, testCategories } from "@/data/tests";
import { cn } from "@/lib/utils";

export function TestExplorer({ tests }: { tests: LabTest[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof testCategories)[number]>("All");
  const inputId = useId();

  // Links like /tests/?category=Thyroid or /tests/?q=vitamin open pre-filtered.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q0 = params.get("q");
    const c0 = params.get("category");
    void Promise.resolve().then(() => {
      if (q0) setQuery(q0);
      if (c0 && (testCategories as readonly string[]).includes(c0)) setCategory(c0 as (typeof testCategories)[number]);
    });
  }, []);

  const counts = useMemo(() => {
    const map = new Map<string, number>([["All", tests.length]]);
    for (const t of tests) map.set(t.category, (map.get(t.category) ?? 0) + 1);
    return map;
  }, [tests]);

  const visibleTests = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tests.filter((test) => {
      const matchesCategory = category === "All" || test.category === category;
      const matchesQuery =
        !q || `${test.name} ${test.category} ${test.description} ${test.sampleType}`.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [category, query, tests]);

  const reset = () => {
    setQuery("");
    setCategory("All");
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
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
            className="min-h-14 w-full rounded-lg border border-line-input bg-surface pl-14 pr-12 text-base text-fg shadow-xs outline-none transition-[border-color,box-shadow] placeholder:text-fg-subtle hover:border-ink-300 focus:border-focus focus:shadow-focus [&::-webkit-search-cancel-button]:hidden"
            placeholder="Search by test name, condition or sample type"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-sm text-fg-subtle hover:bg-surface-muted hover:text-fg"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>

        <div role="group" aria-label="Filter by category" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {testCategories.map((item) => {
            const active = category === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => setCategory(item)}
                aria-pressed={active}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary text-fg-inverse"
                    : "border-line-strong bg-surface text-fg-muted hover:border-ink-300 hover:text-fg",
                )}
              >
                {item === "Fever/Infection" ? "Fever and infection" : item}
                <span className={cn("tabular text-xs", active ? "text-ink-200" : "text-fg-subtle")}>{counts.get(item) ?? 0}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-sm text-fg-subtle" aria-live="polite">
        {visibleTests.length} test{visibleTests.length === 1 ? "" : "s"}
        {category !== "All" ? ` in ${category === "Fever/Infection" ? "fever and infection" : category.toLowerCase()}` : ""}
        {query.trim() ? ` matching “${query.trim()}”` : ""}
      </p>

      {visibleTests.length ? (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {visibleTests.map((test) => (
            <TestCard key={test.slug} test={test} />
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface px-6 py-14 text-center">
          <p className="text-base font-semibold text-fg">No tests match your search</p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-fg-muted">
            Try a different name, or send your prescription and the lab team will find the right tests for you.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <Button variant="secondary" onClick={reset}>
              Clear filters
            </Button>
            <Button href="/upload-prescription">Upload prescription</Button>
          </div>
        </div>
      )}
    </div>
  );
}
