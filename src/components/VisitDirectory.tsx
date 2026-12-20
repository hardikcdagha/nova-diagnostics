"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { packages, type HealthPackage } from "@/data/packages";
import { tests, testCategories } from "@/data/tests";

const groups = ["All", "Health checks", "Thyroid & diabetes", "Other packages"];
const aliases: Record<string, string> = {
  cbc: "Complete blood count", "thyroid-profile": "TFT", tsh: "Thyroid stimulating hormone",
  hba1c: "Glycated haemoglobin", "fasting-blood-sugar": "FBS",
  "post-prandial-blood-sugar": "PPBS", "liver-function-test": "LFT", "kidney-function-test": "KFT",
};

function groupOf(slug: string) {
  if (slug.startsWith("thyroid") || slug.startsWith("diabetes")) return groups[2];
  return slug.includes("check") && !slug.includes("vitamin") ? groups[1] : groups[3];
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
            <p>{item.includedTests.join(" · ")}</p>
            <p>Preparation · {item.fasting}</p>
          </div>
        ))}
      </div>
      <p>Matching test names · {shared.join(", ") || "None listed"}. Please confirm exact coverage with Nova.</p>
    </section>
  );
}

export function VisitDirectory({ kind }: { kind: "tests" | "packages" }) {
  const isPackage = kind === "packages";
  const items = isPackage ? packages : tests;
  const categories: string[] = isPackage ? groups : testCategories;
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [selected, setSelected] = useState<string[]>([]);
  const [compare, setCompare] = useState<string[]>([]);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = categories.find(c => c.toLowerCase() === params.get("category")?.toLowerCase());
    void Promise.resolve().then(() => {
      setQuery(params.get("q") || "");
      setCategory(initial || "All");
    });
  }, [categories]);

  const search = query.toLowerCase().trim().split(/\s+/);
  const matches = items.filter(item => {
    const pkg = "includedTests" in item;
    const group = pkg ? groupOf(item.slug) : item.category;
    const details = pkg ? [...item.includedTests, item.idealFor] : [item.sampleType, aliases[item.slug] || ""];
    const text = [item.name, item.slug, item.description, group, ...details].join(" ").toLowerCase();
    return (category === "All" || group === category) && search.every(word => text.includes(word));
  });
  const compared = packages.filter(item => compare.includes(item.slug));

  return (
    <div className="nova-directory">
      <Breadcrumbs items={[{ label: isPackage ? "Health packages" : "Tests" }]} />
      <h1>{isPackage ? "Health packages" : "Tests in Vashi"}</h1>
      <form role="search" onSubmit={event => {
        event.preventDefault();
        results.current?.focus({ preventScroll: true });
        results.current?.scrollIntoView({ block: "start" });
      }}>
        <label htmlFor="directory-query">{isPackage ? "Search packages" : "Test name or abbreviation"}</label>
        <div className="nova-query">
          <input type="search" id="directory-query" value={query} autoComplete="off"
            onChange={event => setQuery(event.target.value)} placeholder={isPackage ? "Thyroid or diabetes" : "CBC, TFT or HbA1c"} />
          <button className="nova-action" aria-label="Show results"><ArrowRight aria-hidden /></button>
        </div>
      </form>
      {isPackage ? (
        <div className="nova-filters" role="group" aria-label="Package categories">
          {groups.map(group => <button type="button" key={group} aria-pressed={category === group}
            onClick={() => setCategory(group)}>{group}</button>)}
        </div>
      ) : (
        <>
          <Link href="/upload-prescription/" className="nova-more">Upload a prescription</Link>
          <label className="nova-category">Category
            <select value={category} onChange={event => setCategory(event.target.value)}>
              {categories.map(group => <option key={group}>{group}</option>)}
            </select>
          </label>
        </>
      )}
      <div className="nova-results" ref={results} tabIndex={-1}>
        <span role="status">{matches.length} {matches.length === 1 ? "match" : "matches"}</span>
        {isPackage ? compare.length ? (
          <button type="button" onClick={() => setCompare([])}>Clear comparison · {compared.map(item => item.name).join(" + ")}</button>
        ) : "Select Compare on two packages to see which tests overlap." : "Confirm prices and preparation with Nova before your visit."}
      </div>
      {compared.length === 2 && <Comparison choices={compared} clear={() => setCompare([])} />}
      {matches.length === 0 ? (
        <div className="py-8">
          <h2>No {kind} match your search.</h2>
          <button type="button" className="nova-more" onClick={() => { setQuery(""); setCategory("All"); }}>Show all {kind}</button>
        </div>
      ) : !isPackage && <div className="nova-row nova-caption" aria-hidden><span>Test</span><span>Specimen</span></div>}
      {matches.length > 0 && <h2 className="sr-only">{isPackage ? "Matching packages" : "Matching tests"}</h2>}
      {matches.map(item => {
        const pkg = "includedTests" in item;
        const added = selected.includes(item.slug);
        const comparing = compare.includes(item.slug);
        return (
          <article key={item.slug} className={pkg ? "nova-row package" : "nova-row"}>
            <div>
              <h3><Link href={`/${kind}/${item.slug}/`}>{item.name}</Link></h3>
              {!pkg && aliases[item.slug] && <span>{aliases[item.slug]}</span>}
            </div>
            <p>{pkg ? item.includedTests.join(" · ") : item.sampleType}</p>
            <div className="nova-buttons">
              {pkg && <button type="button" aria-pressed={comparing} disabled={!comparing && compare.length === 2}
                onClick={() => setCompare(toggle(compare, item.slug))}>{comparing ? "Comparing" : "Compare"}</button>}
              <button type="button" className="nova-add" aria-pressed={added}
                onClick={() => setSelected(toggle(selected, item.slug))}>
                {added ? <><Check size={17} aria-hidden /> Added</> : "Add to visit"}
              </button>
            </div>
          </article>
        );
      })}
      {selected.length > 0 && (
        <div className="nova-basket">
          <button type="button" onClick={() => setSelected([])}>Clear</button>
          <Link className="nova-action" href={`/book/?items=${selected.join(",")}`} prefetch={false}>
            Review visit ({selected.length}) <ArrowRight size={19} aria-hidden />
          </Link>
        </div>
      )}
    </div>
  );
}
