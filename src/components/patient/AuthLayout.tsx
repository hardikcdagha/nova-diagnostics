import Image from "next/image";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { SmartReportPreview } from "@/components/home/SmartReportPreview";

const POINTS = [
  "Every report in one place, the moment the lab releases it",
  "Each result shown against its normal range, with trends over time",
  "Book home collection for your parents and children from one account",
];

/**
 * Sign-in and create-account frame. On computers: the lab's photo and what a
 * patient gets on the left, the form on the right. On phones: a short photo
 * band with the headline, then the form.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-[calc(100dvh-4rem)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Brand panel */}
      <section aria-label="Nova Diagnostics patient account" className="relative isolate overflow-hidden bg-ink-950 text-fg-inverse">
        <Image src="/images/nova-lab-hero.webp" alt="" fill priority unoptimized sizes="(min-width: 1024px) 52vw, 100vw" className="-z-10 object-cover opacity-35" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-ink-950/40 via-ink-950/70 to-ink-950" />

        {/* Phones and tablets: a short band */}
        <div className="px-5 py-7 sm:px-8 lg:hidden">
          <p className="font-display text-lg italic text-teal-200">Committed to Care!</p>
          <p className="mt-1 font-display text-2xl font-medium leading-tight">Your reports and your family&apos;s health, in one place.</p>
        </div>

        {/* Computers: the full panel */}
        <div className="hidden h-full flex-col justify-between gap-10 px-10 py-12 lg:flex xl:px-16 xl:py-16">
          <div className="max-w-lg">
            <p className="font-display text-xl italic text-teal-200">Committed to Care!</p>
            <h2 className="mt-3 font-display text-display-lg font-medium leading-tight">Your reports and your family&apos;s health, in one place.</h2>
            <ul className="mt-8 flex flex-col gap-3.5">
              {POINTS.map((p) => (
                <li key={p} className="flex gap-3 text-[0.9375rem] leading-7 text-ink-100">
                  <Check className="mt-1.5 size-4 shrink-0 text-teal-300" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <div className="hidden max-w-md xl:block [&_figcaption]:text-ink-300">
            <SmartReportPreview />
          </div>
          <p className="text-xs leading-5 text-ink-300">
            Nova Diagnostics, Sector 14, Vashi. Reports are checked and signed by our pathologist before they reach you.
          </p>
        </div>
      </section>

      {/* Form */}
      <div className="flex justify-center bg-canvas px-5 py-10 sm:px-8 sm:py-14 lg:items-center lg:py-16">
        <div className="w-full max-w-[26rem]">{children}</div>
      </div>
    </div>
  );
}
