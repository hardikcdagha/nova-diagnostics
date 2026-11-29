import Image from "next/image";
import Link from "next/link";
import { ArrowRight, FileText, FileUp, MapPin } from "lucide-react";
import { Button } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { getDirectionsUrl } from "@/lib/utils";

const facts = [
  { value: "34+ years", label: "of diagnostic experience" },
  { value: "Home collection", label: "across Vashi and nearby" },
  { value: "Digital reports", label: "by secure link or email" },
];

export function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-surface">
      <div className="mx-auto grid w-full max-w-[1200px] gap-12 px-4 pb-16 pt-12 sm:px-6 md:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-16 lg:px-8 lg:pb-24 lg:pt-20">
        <div className="min-w-0 animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-medium text-fg-muted">
            <span className="size-1.5 rounded-full bg-teal-500" aria-hidden="true" />
            Pathology laboratory in Sector 14, Vashi
          </p>

          <h1 className="mt-6 text-balance font-display text-display-2xl font-medium text-fg">
            Accurate diagnostics, <em className="font-normal text-accent">committed to care.</em>
          </h1>

          <p className="mt-6 max-w-xl text-pretty text-lg leading-8 text-fg-muted">
            Blood tests, preventive health packages and home sample collection, with reports delivered securely to your phone
            or inbox.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button href="/contact" size="lg" trailingIcon={<ArrowRight />}>
              Book a test
            </Button>
            <Button href="/upload-prescription" size="lg" variant="secondary" icon={<FileUp />}>
              Upload prescription
            </Button>
          </div>
          <Link
            href="/reports"
            className="mt-5 inline-flex items-center gap-2 text-sm font-medium text-fg-muted underline-offset-4 hover:text-fg hover:underline"
          >
            <FileText className="size-4 text-accent" aria-hidden="true" />
            Have a report link? Download your report
          </Link>

          <dl className="mt-12 grid grid-cols-1 gap-6 border-t border-line pt-8 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.value}>
                <dt className="text-base font-semibold text-fg">{f.value}</dt>
                <dd className="mt-1 text-sm text-fg-subtle">{f.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative min-w-0 animate-fade-up [animation-delay:120ms]">
          <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-muted shadow-lg">
            <div className="relative aspect-[4/5] sm:aspect-[5/4] lg:aspect-[4/5]">
              <Image
                src="/images/nova-lab-hero.webp"
                alt="Reception and waiting area at Nova Diagnostics, Vashi"
                fill
                priority
                unoptimized
                sizes="(min-width: 1024px) 45vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
          <a
            href={getDirectionsUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute -bottom-6 left-4 right-4 flex items-center gap-4 rounded-lg border border-line bg-surface p-4 shadow-md transition-shadow hover:shadow-lg sm:left-6 sm:right-auto sm:max-w-sm"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
              <MapPin className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg">Daffodils CHS, Sector 14, Vashi</span>
              <span className="block text-sm text-fg-subtle">
                {siteConfig.city} {siteConfig.postalCode} · Get directions
              </span>
            </span>
          </a>
        </div>
      </div>
    </section>
  );
}
