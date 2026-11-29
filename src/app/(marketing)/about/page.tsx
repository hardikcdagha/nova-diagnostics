import type { Metadata } from "next";
import Image from "next/image";
import { Check, Phone } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { MedicalLeadership } from "@/components/people/MedicalLeadership";
import { TeamSection } from "@/components/people/TeamSection";
import { CTASection } from "@/components/ui/CTASection";
import { MapBlock } from "@/components/ui/MapBlock";
import { siteConfig } from "@/config/site";
import { getCallUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "About Nova Diagnostics",
  description:
    "Learn about Nova Diagnostics, a diagnostic laboratory in Vashi, Navi Mumbai focused on blood tests, health checkups, clear communication and patient support.",
  alternates: {
    canonical: "/about",
  },
};

const services = [
  "Blood tests and routine diagnostics",
  "Health packages and preventive checkups",
  "Home sample collection",
  "Prescription reading and test identification",
  "Digital reports by secure link or email",
  "Help with booking and preparation",
];

const principles: Array<[string, string]> = [
  ["Careful sample handling", "Methodical collection and processing, whether at the lab or at your home."],
  ["Clear communication", "Plain answers on preparation, timing and what your test involves."],
  ["Convenience", "Walk in, book a home visit, or send a prescription on WhatsApp."],
];

export default function AboutPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "About" }]}
        eyebrow="About Nova Diagnostics"
        title="Over three decades of diagnostic experience, close to home"
        description="Nova Diagnostics serves families in Vashi and across Navi Mumbai with blood tests, health checkups, home sample collection and help with prescriptions."
        actions={
          <Button href={getCallUrl()} icon={<Phone />}>
            Call {siteConfig.displayPhone}
          </Button>
        }
        aside={
          <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-surface-muted">
            <Image
              src="/images/nova-lab-hero.webp"
              alt="Reception area at Nova Diagnostics, Vashi"
              fill
              sizes="(min-width: 1024px) 40vw, 100vw"
              className="object-cover"
              priority
              unoptimized
            />
          </div>
        }
      />

      <Section>
        <Container className="grid gap-12 lg:grid-cols-2 lg:gap-20">
          <SectionHeader
            eyebrow="What we do"
            title="Everyday diagnostics, done carefully"
            description="Most of what patients need from a lab, in one place, with a team that picks up the phone."
          />
          <ul className="grid gap-3 sm:grid-cols-2">
            {services.map((item) => (
              <li key={item} className="flex items-start gap-3 rounded-md border border-line bg-surface px-4 py-3.5 text-[0.9375rem] text-fg">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <MedicalLeadership />

      <TeamSection />

      <Section tone="surface" className="border-y border-line">
        <Container>
          <SectionHeader eyebrow="How we work" title="What patients can expect" />
          <ul className="mt-12 grid gap-10 md:grid-cols-3">
            {principles.map(([title, desc], i) => (
              <li key={title}>
                <span className="font-display text-3xl font-medium text-accent" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-3 text-lg font-semibold text-fg">{title}</h3>
                <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">{desc}</p>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section>
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-16">
          <SectionHeader eyebrow="Visit" title="Find us in Sector 14, Vashi" description="Shop No. 27, Daffodils CHS, Sector 14. Call ahead and we'll confirm timings and preparation." />
          <MapBlock />
        </Container>
      </Section>

      <CTASection title="Book with Nova Diagnostics" description="Call, WhatsApp or send a booking request and the team will take it from there." />
    </>
  );
}
