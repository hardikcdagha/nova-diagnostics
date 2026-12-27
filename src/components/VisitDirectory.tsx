"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useVisit } from "./VisitSelection";
import { PatientSelect } from "./forms/PatientSelect";
import { aliases, matchesCatalogue, suggestsTest } from "@/lib/catalogueSearch";
import { PackagePrice } from "./PackagePrice";
import { CartAction, RequestQuote } from "./booking/Cart";
import { fastingLabel } from "@/lib/utils";
import { overlaps } from "@/lib/overlaps";
import { ArrowRight, FileUp, Search, X } from "lucide-react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { getPackageBySlug, packages, type HealthPackage } from "@/data/packages";
import { testCategories } from "@/data/tests";

import { rateRequired, useBookingCatalogue } from "./booking/Catalogue";
import { estimate, inr, offer } from "@/lib/booking";

const groups = ["All", "Health checks", "Thyroid & diabetes", "Other packages"];
function groupOf(slug: string) {
  if (slug.startsWith("thyroid") || slug.startsWith("diabetes")) return groups[2];
  return slug.includes("check") ? groups[1] : groups[3];
}

function toggle(values: string[], value: string) {
  return values.includes(value) ? values.filter(v => v !== value) : [...values, value];
}

function Comparison({ choices, clear }: { choices: HealthPackage[]; clear: () => void }) {
  const [a, b] = choices;
  const shared = a.includedTests.filter(t => b.includedTests.some(u => t.toLowerCase() === u.toLowerCase()));
  return (
    <section className="nova-comparison" aria-label="Package comparison">
      <div className="flex justify-between gap-4">
        <h2>Package comparison</h2>
        <button type="button" className="text-accent" onClick={clear}>Clear comparison</button>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        {choices.map(item => (
          <div key={item.slug}>
            <h3>{item.name}</h3>
            <PackagePrice healthPackage={item} />
            <p>{item.includedTests.join(" · ")}</p>
            <p>{fastingLabel(item.fasting)}</p>
          </div>
        ))}
      </div>
      <p>Included in both · {shared.join(", ") || "None listed"}</p>
    </section>
  );
}

export function VisitDirectory({ kind }: { kind: "tests" | "packages" }) {
  const isPackage = kind === "packages";
  const { entries, prices, ready, error, refresh } = useBookingCatalogue();
  const items = isPackage ? packages : entries;
  const categories = useMemo(() => isPackage ? groups : [...new Set<string>([...testCategories, ...entries.map(item => item.category)])], [isPackage, entries]);
  const { selected, setOpen, compare, setCompare, filters, setFilters } = useVisit();
  const quote = estimate(selected.map(slug => prices.get(slug)), "lab");
  const { query, category } = filters[kind] ?? { query: "", category: "All" };
  function update(query: string, category: string) {
    // A shared search link should seed the first view only. Keep subsequent changes in memory.
    const url = new URL(window.location.href);
    if (url.searchParams.has("q") || url.searchParams.has("category")) {
      url.searchParams.delete("q");
      url.searchParams.delete("category");
      window.history.replaceState(window.history.state, "", url);
    }
    setFilters(prev => ({ ...prev, [kind]: { query, category } }));
  }
  const results = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const comparison = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = categories.find(c => c.toLowerCase() === params.get("category")?.toLowerCase());
    if (!initial && !params.has("q")) return;
    setFilters(prev => ({ ...prev, [kind]: { query: params.get("q") || "", category: initial || "All" } }));
  }, [categories, kind, setFilters]);

  function comparePackage(slug: string) {
    const next = toggle(compare, slug);
    setCompare(next);
    if (next.length === 2) requestAnimationFrame(() => {
      comparison.current?.focus({ preventScroll: true });
      comparison.current?.scrollIntoView({ block: "start" });
    });
  }

  const matches = items.filter(item => {
    const pkg = "includedTests" in item;
    const group = pkg ? groupOf(item.slug) : item.category;
    const details = pkg ? [...item.includedTests, item.idealFor] : [item.sampleType, prices.get(item.slug)?.code ?? "", prices.get(item.slug)?.name ?? ""];
    return (category === "All" || group === category) && matchesCatalogue(query, item.slug, item.name, item.description, group, ...details);
  });
  const compared = packages.filter(item => compare.includes(item.slug));

  return (
    <div className="nova-directory">
      <Breadcrumbs items={[{ label: isPackage ? "Health packages" : "Tests" }]} />
      <div className="nova-directory-title">
        <h1>{isPackage ? "Health packages" : "Tests in Vashi"}</h1>
        {!isPackage && <Link href="/upload-prescription/"><FileUp size={18} aria-hidden />Upload a prescription</Link>}
      </div>
      <Link href="/rates/" className="inline-block my-3 text-accent underline underline-offset-4">All rates · दरपत्रक · शुल्क सूची</Link>
      {!isPackage && <p className="nova-offer">{offer} Home collection is free in covered areas.</p>}
      <form className="nova-search-tools" role="search" onSubmit={event => {
        event.preventDefault();
        results.current?.focus({ preventScroll: true });
        results.current?.scrollIntoView({ block: "start" });
      }}>
        <div>
          <label htmlFor="directory-query">{isPackage ? "Search packages" : "Test name or abbreviation"}</label>
          <div className="nova-query">
            <Search size={20} aria-hidden />
            <input ref={input} type="search" id="directory-query" value={query} autoComplete="off" enterKeyHint="search"
              onChange={event => update(event.target.value, category)} placeholder={isPackage ? "Thyroid or diabetes" : "CBC, TFT or HbA1c"} />
            {query && <button type="button" aria-label="Clear search" onClick={() => {
              update("", category);
              input.current?.focus();
            }}><X size={18} aria-hidden /></button>}
          </div>
        </div>
        {!isPackage && <div className="nova-category">
          <label htmlFor="test-category">Category</label>
          <PatientSelect id="test-category" value={category} onChange={value => update(query, value)}
            options={categories.map(value => ({ value, label: value === "All" ? "All categories" : value }))} />
        </div>}
      </form>
      {isPackage && (
        <div className="nova-filters" role="group" aria-label="Package categories">
          {groups.map(group => <button type="button" key={group} aria-pressed={category === group}
            onClick={() => update(query, group)}>{group}</button>)}
        </div>
      )}
      <div className="nova-results" ref={results} tabIndex={-1}>
        <span role="status">{matches.length} {matches.length === 1 ? "match" : "matches"}</span>
        {isPackage ? compare.length === 1 ? (
          <span>Choose one more to compare with {compared[0].name}. <button type="button" onClick={() => setCompare([])}>Cancel</button></span>
        ) : !compare.length && "Select two packages to compare." : error ? <button type="button" onClick={refresh}>Prices unavailable · Retry</button> : ready ? "Online discounts apply to tests added to the cart." : "Checking lab prices…"}
      </div>
      {isPackage && compared.length === 2 && <div ref={comparison} tabIndex={-1} className="scroll-mt-28">
        <Comparison choices={compared} clear={() => setCompare([])} />
      </div>}
      {matches.length === 0 ? (
        <div className="py-8">
          <h2>No {kind} match your search.</h2>
          {query.length>2 && !isPackage && entries.filter(t=>suggestsTest(query,t.slug,t.name,prices.get(t.slug)?.code||"", aliases[t.slug]||"")).slice(0,3).map(t=>
            <button key={t.slug} className="nova-more mr-4" onClick={()=>update(t.name,"All")}>Try {t.name}</button>)}
          <Link className="nova-more mr-4" href="/upload-prescription/">Upload prescription</Link>
          <button type="button" className="nova-more" onClick={() => { update("", "All"); input.current?.focus(); }}>Show all {kind}</button>
        </div>
      ) : !isPackage && <div className="nova-row nova-caption" aria-hidden><span>Test</span><span>Specimen</span><span className="nova-amount">Price</span></div>}
      {matches.length > 0 && <h2 className="sr-only">{isPackage ? "Matching packages" : "Matching tests"}</h2>}
      {matches.map(item => {
        const pkg = "includedTests" in item;
        const healthPackage = pkg ? item : getPackageBySlug(item.slug);
        const rate = prices.get(item.slug);
        const unavailable = !pkg && rateRequired(item.slug) && !rate;

        const comparing = compare.includes(item.slug);
        return (
          <article key={item.slug} className={pkg ? "nova-row package" : "nova-row"}>
            <div>
              <h3>{pkg || item.detail ? <Link href={`/${kind}/${item.slug}/`}>{item.name}</Link> : item.name}</h3>
              {pkg && <PackagePrice healthPackage={item} />}
              {!pkg && aliases[item.slug] && <span>{aliases[item.slug]}</span>}
            </div>
            <p>{pkg ? item.includedTests.join(" · ") : item.sampleType}</p>
            {!pkg && (healthPackage ? (
              <div className="nova-amount"><PackagePrice healthPackage={healthPackage} compact /></div>
            ) : (
              <strong className="nova-amount">{rate ? inr(rate.price_inr) : unavailable ? ready || error ? "Unavailable" : "Checking…" : "Quote only"}</strong>
            ))}
            <div className="nova-buttons">
              {pkg && <button type="button" aria-pressed={comparing} disabled={!comparing && compare.length === 2}
                aria-label={`Compare ${item.name}`} onClick={() => comparePackage(item.slug)}>{comparing ? "Comparing" : "Compare"}</button>}
              {healthPackage ? <RequestQuote name={item.name} label="Enquire now" /> : (
                <CartAction slug={item.slug} name={item.name} price={rate?.price_inr} loading={unavailable && !ready && !error} />
              )}
            </div>
          </article>
        );
      })}
      {selected.length > 0 && (
        <div className="nova-basket">
          <div className="nova-estimate" aria-live="polite">
            {quote.total !== null ? <><strong>{inr(quote.total)} at Nova</strong><span>{inr(quote.subtotal)} at home</span></> : <strong>{selected.length} selected</strong>}
          </div>
          {overlaps(quote.tests).length>0&&<span className="cart-warning">Possible overlap · {overlaps(quote.tests)[0]}</span>}
          <button className="nova-action" onClick={()=>setOpen(true)}>View cart ({selected.length}) <ArrowRight size={18} aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
