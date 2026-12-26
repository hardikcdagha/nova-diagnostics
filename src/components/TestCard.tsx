import Link from "next/link";
import { ArrowRight, Clock, Droplets, Home, Utensils } from "lucide-react";
import { PackageCard } from "./PackageCard";
import { getPackageBySlug } from "@/data/packages";
import type { LabTest } from "@/data/tests";
import { fastingLabel, hasPrice } from "@/lib/utils";

export function TestCard({ test }: { test: LabTest }) {
  const healthPackage = getPackageBySlug(test.slug);
  if (healthPackage) return <PackageCard healthPackage={healthPackage} />;

  return (
    <article className="group relative flex h-full flex-col rounded-lg border border-line bg-surface p-6 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-md">
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">{test.category}</p>
        {hasPrice(test.price) ? <span className="tabular text-sm font-semibold text-fg">{test.price}</span> : null}
      </div>
      <h3 className="mt-3 text-xl font-semibold text-fg">
        <Link href={`/tests/${test.slug}`} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
          {test.name}
        </Link>
      </h3>
      <p className="mt-2 line-clamp-2 text-[0.9375rem] leading-7 text-fg-muted">{test.description}</p>
      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line pt-5 text-sm text-fg-muted">
        <div className="flex items-center gap-2">
          <Droplets className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
          <dt className="sr-only">Sample</dt>
          <dd>{test.sampleType}</dd>
        </div>
        <div className="flex items-center gap-2">
          <Utensils className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
          <dt className="sr-only">Fasting</dt>
          <dd>{fastingLabel(test.fasting)}</dd>
        </div>
        <div className="col-span-2 flex items-center gap-2">
          <Clock className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
          <dt className="sr-only">Report time</dt>
          <dd>{test.reportTime}</dd>
        </div>
        {test.homeCollection ? (
          <div className="col-span-2 flex items-center gap-2">
            <Home className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
            <dt className="sr-only">Home collection</dt>
            <dd>Home collection available</dd>
          </div>
        ) : null}
      </dl>
      <span className="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-semibold text-accent">
        Details and preparation
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </article>
  );
}
