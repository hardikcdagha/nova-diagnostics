import Link from "next/link";
import { ArrowRight, Check, Clock, Utensils } from "lucide-react";
import type { HealthPackage } from "@/data/packages";
import { PackageCart } from "./booking/Cart";
import { PackagePrice } from "./PackagePrice";
import { fastingLabel } from "@/lib/utils";

export function PackageCard({ healthPackage }: { healthPackage: HealthPackage }) {
  const shown = healthPackage.includedTests.slice(0, 4);
  const more = healthPackage.includedTests.length - shown.length;

  return (
    <article className="group relative flex h-full flex-col rounded-lg border border-line bg-surface shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-md">
      <div className="p-6 pb-5">
        <div className="flex items-start justify-between gap-4">
          {healthPackage.highlight ? (
            <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800">
              {healthPackage.highlight}
            </span>
          ) : (
            <span />
          )}
        </div>
        <h3 className="mt-4 font-display text-2xl font-medium text-fg">
          <Link href={`/packages/${healthPackage.slug}`} className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none">
            {healthPackage.name}
          </Link>
        </h3>
        <PackagePrice healthPackage={healthPackage} />
        <p className="mt-1.5 text-sm text-fg-subtle">For {healthPackage.idealFor.charAt(0).toLowerCase() + healthPackage.idealFor.slice(1)}</p>
        <p className="mt-4 text-[0.9375rem] leading-7 text-fg-muted">{healthPackage.description}</p>
      </div>
      <div className="flex flex-1 flex-col border-t border-line p-6 pt-5">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-subtle">Includes</p>
        <ul className="mt-3 grid gap-2 text-sm text-fg">
          {shown.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
          {more > 0 ? <li className="pl-6.5 text-fg-subtle">+ {more} more</li> : null}
        </ul>
        <dl className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg-muted">
          <div className="flex items-center gap-2">
            <Utensils className="size-4 text-fg-subtle" aria-hidden="true" />
            <dt className="sr-only">Fasting</dt>
            <dd>{fastingLabel(healthPackage.fasting)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-fg-subtle" aria-hidden="true" />
            <dt className="sr-only">Report time</dt>
            <dd>{healthPackage.reportTime}</dd>
          </div>
        </dl>
        <span className="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-semibold text-accent">
          See what&apos;s included
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
        <div className="relative mt-4 self-start"><PackageCart healthPackage={healthPackage} /></div>
      </div>
    </article>
  );
}
