import Image from "next/image";
import Link from "next/link";
import { CalendarCheck, CheckCircle2, Download, FileUp, Home, MapPin, MessageCircle } from "lucide-react";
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
            Lab tests at home in Navi Mumbai. <em className="font-normal text-accent">Reports on WhatsApp.</em>
          </h1>
          <p className="mt-5 max-w-xl text-pretty text-lg leading-8 text-fg-muted">
            Book a test or a health package, or send your prescription. A collector visits at a time that suits you, and your report arrives as a secure link.
          </p>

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
            <div className="absolute bottom-4 right-4 w-64 rounded-xl border border-line bg-surface p-4 shadow-md" aria-hidden="true">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-fg">Your report is ready</span>
                <CheckCircle2 className="size-4 text-success" />
              </div>
              <p className="mt-1 text-xs leading-5 text-fg-subtle">Sent as a secure link on WhatsApp, and saved in your account.</p>
            </div>
          </div>
          <PincodeCheck />
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1200px] px-4 pb-12 sm:px-6 lg:px-8">
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {quick.map(({ href, icon: Icon, title, text, external }) => (
            <li key={title}>
              <Link
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="group flex h-full flex-col items-start gap-2.5 rounded-xl border border-line bg-canvas p-4 transition-colors hover:border-line-strong hover:bg-surface sm:flex-row sm:items-center sm:gap-3"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-teal-50 text-accent">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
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
