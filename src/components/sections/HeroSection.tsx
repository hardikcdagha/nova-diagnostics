import Image from "next/image";
import Link from "next/link";
import { CalendarCheck, Download, FileUp, Home, MapPin, MessageCircle } from "lucide-react";
import { Button } from "@/components/ds";
import { HeroSearch, PincodeCheck } from "@/components/home/HeroSearch";
import { getDirectionsUrl, getWhatsappUrl } from "@/lib/utils";

const quick = [
  { href: "/book/", icon: Home, title: "Home collection", text: "Pick a date and time" },
  { href: "/upload-prescription/", icon: FileUp, title: "Upload prescription", text: "We'll read it for you" },
  { href: "/reports/", icon: Download, title: "Download report", text: "Report number and mobile" },
  { href: getDirectionsUrl(), icon: MapPin, title: "Visit the lab", text: "Sector 14, Vashi", external: true },
];

export function HeroSection() {
  return (
    <section className="bg-surface">
      <div className="mx-auto grid w-full max-w-[1200px] gap-12 px-4 pb-10 pt-10 sm:px-6 md:pt-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14 lg:px-8 lg:pb-14">
        <div className="min-w-0 animate-fade-up">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-medium text-fg-muted">
            <span className="size-1.5 rounded-full bg-teal-500" aria-hidden="true" />
            Pathology lab in Sector 14, Vashi · 34+ years
          </p>
          <h1 className="mt-5 text-balance font-display text-display-xl font-medium text-fg sm:text-display-2xl lg:text-display-xl xl:text-[3.75rem] xl:leading-[1.05]">
            Accurate diagnostics, <em className="font-normal text-accent">committed to care.</em>
          </h1>
          <p className="mt-5 max-w-xl text-pretty text-lg leading-8 text-fg-muted">
            Trusted pathology laboratory in Sector 14, Vashi, serving Navi Mumbai for over 34 years. Visit the lab, or book a home sample collection.
          </p>

          <div data-christmas-offer />
          <div className="mt-8">
            <HeroSearch />
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Button href="/book/" size="lg" icon={<CalendarCheck />}>
              Book a test
            </Button>
            <Button href="/upload-prescription/" size="lg" variant="secondary" icon={<FileUp />}>
              Upload prescription
            </Button>
            <Button
              href={getWhatsappUrl()}
              size="lg"
              variant="secondary"
              icon={<MessageCircle className="text-[#1f9d55]" />}
            >
              Book on WhatsApp
            </Button>
          </div>
          <p className="mt-8 max-w-xl border-t border-line pt-5 text-sm leading-6 text-fg-muted">
            Every report checked and signed by our pathologist. Home collection across Vashi and nearby. Results on WhatsApp, and in your account with trends over time.
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-4 animate-fade-up [animation-delay:120ms]">
          <div className="relative overflow-hidden rounded-2xl border border-line bg-surface-muted shadow-lg">
            <div className="relative aspect-[4/3] lg:aspect-[5/4]">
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
          <p className="-mt-1 text-xs text-fg-subtle">Reception and waiting area, Sector 14, Vashi</p>
          <PincodeCheck />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1200px] px-4 pb-12 sm:px-6 lg:px-8">
        <ul className="grid grid-cols-2 overflow-hidden rounded-xl border border-line lg:grid-cols-4 [&>li:nth-child(odd)]:border-r [&>li:nth-child(-n+2)]:border-b lg:[&>li]:border-b-0 lg:[&>li:not(:last-child)]:border-r [&>li]:border-line">
          {quick.map(({ href, icon: Icon, title, text, external }) => (
            <li key={title}>
              <Link
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="group flex h-full flex-col items-start gap-2 bg-canvas p-4 transition-colors hover:bg-surface sm:flex-row sm:items-center sm:gap-3"
              >
                <Icon className="size-5 shrink-0 text-accent" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{title}</span>
                  <span className="block text-sm text-fg-subtle">{text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
