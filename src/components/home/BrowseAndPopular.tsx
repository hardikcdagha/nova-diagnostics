"use client";

import Link from "next/link";
import { useState } from "react";
import { Activity, ArrowRight, Droplet, Flame, Heart, Sun, Thermometer, UserRound, Waves } from "lucide-react";
import { Segmented } from "@/components/ds";
import { packages } from "@/data/packages";
import { tests } from "@/data/tests";
import { siteConfig } from "@/config/site";
import { fastingLabel, hasPrice } from "@/lib/utils";

const concerns = [
  { label: "Diabetes", category: "Diabetes", icon: Droplet },
  { label: "Thyroid", category: "Thyroid", icon: Activity },
  { label: "Heart", category: "Heart Health", icon: Heart },
  { label: "Liver", category: "Liver", icon: Flame },
  { label: "Kidney", category: "Kidney", icon: Waves },
  { label: "Vitamins", category: "Vitamins", icon: Sun },
  { label: "Fever and infection", category: "Fever/Infection", icon: Thermometer },
  { label: "Full body", category: "", icon: UserRound, href: "/packages/full-body-checkup/" },
];

export function BrowseByConcern() {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
      {concerns.map(({ label, category, icon: Icon, ...rest }) => (
        <li key={label}>
          <Link
            href={"href" in rest && rest.href ? rest.href : `/tests/?category=${encodeURIComponent(category)}`}
            className="flex h-full flex-col items-center gap-3 rounded-xl border border-line bg-surface px-3 py-5 text-center text-sm font-medium text-fg transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm"
          >
            <span className="grid size-11 place-items-center rounded-full bg-teal-50 text-accent">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

type Tab = "packages" | "tests";

/** "Most booked" strip with Tests / Packages tabs. Prices appear only once published. */
export function MostBooked() {
  const [tab, setTab] = useState<Tab>("packages");
  const popularTests = siteConfig.popularTests
    .map((slug) => tests.find((t) => t.slug === slug))
    .filter((t): t is (typeof tests)[number] => Boolean(t))
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Most booked</p>
          <h2 className="mt-2 font-display text-display-md font-medium text-fg">Start with what most patients book</h2>
        </div>
        <Segmented<Tab>
          label="Show"
          value={tab}
          onChange={setTab}
          options={[
            { value: "packages", label: "Health packages" },
            { value: "tests", label: "Single tests" },
          ]}
        />
      </div>

      {tab === "packages" ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {packages.slice(0, 8).map((p, i) => (
            <li key={p.slug} className="flex flex-col rounded-xl border border-line bg-surface p-5 shadow-xs">
              {i === 1 ? (
                <span className="mb-3 self-start rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800">Most booked</span>
              ) : null}
              <h3 className="text-base font-semibold text-fg">
                <Link href={`/packages/${p.slug}/`} className="hover:text-accent">
                  {p.name}
                </Link>
              </h3>
              <p className="mt-1 text-sm text-fg-subtle">
                {p.includedTests.length} test groups · {fastingLabel(p.fasting)}
              </p>
              <p className="mt-1 text-sm text-fg-subtle">{p.reportTime}</p>
              <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                {hasPrice(p.price) ? <span className="tabular text-lg font-bold text-fg">{p.price}</span> : <span className="text-sm text-fg-subtle">Price on booking</span>}
                <Link href={`/book/?item=${p.slug}`} className="inline-flex min-h-9 items-center rounded-md bg-primary px-4 text-sm font-semibold text-fg-inverse hover:bg-primary-hover">
                  Book
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {popularTests.map((t) => (
            <li key={t.slug} className="flex flex-col rounded-xl border border-line bg-surface p-5 shadow-xs">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">{t.category === "Fever/Infection" ? "Fever and infection" : t.category}</p>
              <h3 className="mt-2 text-base font-semibold text-fg">
                <Link href={`/tests/${t.slug}/`} className="hover:text-accent">
                  {t.name}
                </Link>
              </h3>
              <p className="mt-1 text-sm text-fg-subtle">
                {t.sampleType} · {fastingLabel(t.fasting)}
              </p>
              <div className="mt-auto flex items-center justify-between gap-3 pt-5">
                {hasPrice(t.price) ? <span className="tabular text-lg font-bold text-fg">{t.price}</span> : <span className="text-sm text-fg-subtle">Price on booking</span>}
                <Link href={`/book/?item=${t.slug}`} className="inline-flex min-h-9 items-center rounded-md bg-primary px-4 text-sm font-semibold text-fg-inverse hover:bg-primary-hover">
                  Book
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Link href={tab === "packages" ? "/packages/" : "/tests/"} className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-accent hover:text-accent-hover">
        {tab === "packages" ? "See all packages" : "See all tests"}
        <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
