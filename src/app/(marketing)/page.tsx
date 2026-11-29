import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  FileText,
  LineChart,
  MessageCircle,
  ShieldCheck,
  User,
} from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { BrowseByConcern, MostBooked } from "@/components/home/BrowseAndPopular";
import { SmartReportPreview, WhyNova } from "@/components/home/SmartReportPreview";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { MapBlock } from "@/components/ui/MapBlock";
import { HeroSection } from "@/components/sections/HeroSection";
import { CTASection } from "@/components/ui/CTASection";
import { siteConfig } from "@/config/site";
import { getWhatsappUrl, safeJsonLd } from "@/lib/utils";
import Image from "next/image";

export const metadata: Metadata = {
  title: {
    absolute:
      "Nova Diagnostics | Blood Tests and Health Checkups in Vashi, Navi Mumbai",
  },
  description:
    "Book blood tests, health packages, prescription support and home sample collection with Nova Diagnostics in Vashi, Navi Mumbai.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "Nova Diagnostics | Blood Tests and Health Checkups in Vashi, Navi Mumbai",
    description: siteConfig.description,
    url: siteConfig.url,
    images: [{ url: "/images/nova-lab-hero.jpg", alt: "Nova Diagnostics, Vashi" }],
  },
};

const homeFaqs = [
  {
    question: "Do I need fasting for all blood tests?",
    answer:
      "No. Many routine tests do not require fasting. However, some tests do have specific requirements. Lipid Profile usually requires 12–14 hours fasting, Full Body Checkup requires 12 hours fasting, and Post Prandial Blood Sugar sample is collected 2 hours after a meal. Our team will confirm preparation instructions while booking.",
  },
  {
    question: "Do you provide home sample collection?",
    answer:
      "Yes, home collection is available in Vashi and nearby Navi Mumbai areas based on slot availability.",
  },
  {
    question: "How do I book a test?",
    answer:
      "Book online in five short steps (tests, address, patient, time, review), or call or WhatsApp the lab. You can also upload a prescription and we'll suggest the tests.",
  },
  {
    question: "When will I receive my reports?",
    answer:
      "Many routine tests are ready same day or next day. Some tests take longer. Timelines are confirmed at booking.",
  },
  {
    question: "Can I see my results online?",
    answer:
      "Yes. Every report comes as a secure link, and if you sign in with the email you gave the lab, you can see all your reports in one place. Reports from the lab's new system can also be read on screen, with each value shown against its normal range and how it has changed since your last test.",
  },
  {
    question: "Can I book for my parents or family?",
    answer:
      "Yes. Book for anyone, and if you have an account, save family members once and pick them in one tap next time.",
  },
  {
    question: "Which areas do you serve for home collection?",
    answer:
      "Vashi, Sanpada, Kopar Khairane, Turbhe, Ghansoli, Nerul, Juinagar, APMC area and nearby Navi Mumbai areas.",
  },
];

const homeSteps = [
  { title: "Choose a test or send your prescription", text: "Pick from the catalogue, or share a photo of your prescription and we'll identify the tests." },
  { title: "Pick a convenient slot", text: "The team confirms your time, address and any fasting instructions by phone or WhatsApp." },
  { title: "Sample collected, report sent digitally", text: "Your report arrives as a secure link on WhatsApp or by email when it's ready." },
];

const reportPoints = [
  { icon: LineChart, title: "Trends across visits", desc: "See whether a value is going up or down, with your earlier results alongside." },
  { icon: User, title: "One account for the family", desc: "Reports for everyone who shares your email, and family members saved for booking." },
  { icon: ShieldCheck, title: "Verified before release", desc: "A pathologist checks and signs each report. Links can be withdrawn if shared by mistake." },
];

export default function HomePage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "MedicalBusiness",
    name: siteConfig.businessName,
    url: siteConfig.url,
    telephone: siteConfig.phone,
    email: siteConfig.email,
    image: `${siteConfig.url}/images/nova-lab-hero.jpg`,
    address: {
      "@type": "PostalAddress",
      streetAddress: siteConfig.address,
      addressLocality: "Navi Mumbai",
      addressRegion: siteConfig.state,
      postalCode: siteConfig.postalCode,
      addressCountry: siteConfig.country,
    },
    areaServed: siteConfig.serviceAreas,
    medicalSpecialty: "Pathology",
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />

      <HeroSection />

      <Section tone="surface" spacing="sm" className="pt-0! sm:pt-0!">
        <Container>
          <WhyNova />
        </Container>
      </Section>

      {/* Browse by concern */}
      <Section tone="canvas" className="border-t border-line" spacing="md">
        <Container className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Browse by concern</p>
              <h2 className="mt-2 font-display text-display-md font-medium text-fg">What would you like to check?</h2>
            </div>
            <Link href="/tests/" className="text-sm font-semibold text-accent hover:underline">
              All tests
            </Link>
          </div>
          <BrowseByConcern />
        </Container>
      </Section>

      {/* Most booked */}
      <Section tone="surface" spacing="md">
        <Container>
          <MostBooked />
        </Container>
      </Section>

      {/* Home sample collection */}
      <Section tone="ink" className="relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-32 top-0 size-[28rem] rounded-full bg-teal-500/15 blur-3xl"
        />
        <Container className="relative grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-20">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-300">Home sample collection</p>
            <h2 className="mt-4 text-balance font-display text-display-lg font-medium">
              We come to you, across Vashi and nearby
            </h2>
            <p className="mt-5 max-w-lg text-pretty text-lg leading-8 text-ink-200">
              Useful for senior citizens, busy mornings and fasting tests. Book a slot and a collector from the lab visits your home.
            </p>
            <ul className="mt-8 flex flex-wrap gap-2" aria-label="Areas served">
              {siteConfig.serviceAreas.map((area) => (
                <li key={area} className="rounded-full border border-white/15 px-3 py-1 text-sm text-ink-100">
                  {area}
                </li>
              ))}
            </ul>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Button href="/book/" variant="inverse" size="lg" trailingIcon={<ArrowRight />}>
                Book home collection
              </Button>
              <Button href={getWhatsappUrl("Hello Nova Diagnostics, I would like to book a home sample collection.")} variant="inverse-outline" size="lg" icon={<MessageCircle />}>
                Ask on WhatsApp
              </Button>
            </div>
          </div>
          <ol className="grid gap-4">
            {homeSteps.map((step, i) => (
              <li key={step.title} className="flex gap-5 rounded-lg border border-white/10 bg-white/[0.04] p-6">
                <span className="font-display text-3xl font-medium leading-none text-teal-300" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="font-semibold text-fg-inverse">{step.title}</h3>
                  <p className="mt-1.5 text-[0.9375rem] leading-7 text-ink-200">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      {/* Reports */}
      <Section tone="surface">
        <Container className="grid gap-12 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-20">
          <div>
            <SectionHeader
              eyebrow="Your reports"
              title="Understand your results, not just receive them"
              description="Your report arrives as a secure link on WhatsApp or email. Sign in with the same email and every report is in one place, with each value shown against its normal range and how it has changed since your last test."
            />
            <ul className="mt-8 flex flex-col gap-4">
              {reportPoints.map(({ icon: Icon, title, desc }) => (
                <li key={title} className="flex gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-accent">
                    <Icon className="size-[1.125rem]" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-fg">{title}</h3>
                    <p className="mt-0.5 text-[0.9375rem] leading-7 text-fg-muted">{desc}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button href="/patient/login" icon={<FileText />}>
                Sign in to your reports
              </Button>
              <Button href="/reports" variant="secondary">
                Open a report link
              </Button>
            </div>
          </div>
          <SmartReportPreview />
        </Container>
      </Section>

      {/* Leadership */}
      <Section tone="canvas" className="border-y border-line">
        <Container>
          <SectionHeader
            eyebrow="Leadership"
            title="The people behind your results"
            description="Nova Diagnostics is run by an experienced laboratory team with a consultant pathologist."
            actions={
              <Button href="/about#medical-leadership" variant="secondary" trailingIcon={<ArrowRight />}>
                About the lab
              </Button>
            }
          />
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {siteConfig.doctors.map((doctor) => (
              <DoctorTeaser key={doctor.name} doctor={doctor} />
            ))}
          </div>
        </Container>
      </Section>

      {/* Visit */}
      <Section tone="surface">
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-16">
          <SectionHeader
            eyebrow="Visit the lab"
            title="Sector 14, Vashi"
            description="Walk in for sample collection, or call ahead and we'll confirm timings and any preparation for your test."
          />
          <MapBlock />
        </Container>
      </Section>

      {/* FAQ */}
      <Section tone="canvas" className="border-t border-line">
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-16">
          <div>
            <SectionHeader
              eyebrow="Questions"
              title="Before you book"
              description="Quick answers to what patients ask most. For anything else, WhatsApp the lab."
            />
            <Button href={getWhatsappUrl()} variant="secondary" icon={<MessageCircle />} className="mt-8">
              Ask a question
            </Button>
          </div>
          <FAQAccordion items={homeFaqs} />
        </Container>
      </Section>

      <CTASection />
    </>
  );
}

/* Leadership card for the homepage */
function DoctorTeaser({ doctor }: { doctor: (typeof siteConfig.doctors)[number] }) {
  const initials = doctor.name
    .replace(/^Dr\.\s*/i, "")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2);

  return (
    <article className="flex flex-col gap-6 rounded-lg border border-line bg-surface p-6 shadow-xs sm:flex-row sm:items-center sm:p-7">
      <div className="relative size-28 shrink-0 overflow-hidden rounded-md bg-ink-950 sm:size-32">
        {doctor.imageAvailable !== false ? (
          <Image
            src={doctor.image}
            alt={`Portrait of ${doctor.name}`}
            fill
            sizes="128px"
            className="object-cover object-top"
            unoptimized
          />
        ) : (
          <span className="grid size-full place-items-center font-display text-2xl text-fg-inverse">{initials}</span>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">{doctor.role}</p>
        <h3 className="mt-2 font-display text-2xl font-medium text-fg">{doctor.name}</h3>
        {doctor.degree && !doctor.degree.startsWith("[") ? (
          <p className="mt-1 text-sm font-medium text-fg-muted">{doctor.degree}</p>
        ) : null}
        <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">{doctor.summary}</p>
      </div>
    </article>
  );
}
