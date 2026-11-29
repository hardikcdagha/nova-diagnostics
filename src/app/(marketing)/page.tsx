import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ClipboardList,
  FileText,
  FileUp,
  FlaskConical,
  Home,
  Link2,
  MessageCircle,
  ShieldCheck,
  User,
} from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { TestSearch } from "@/components/TestSearch";
import { tests } from "@/data/tests";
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
      "Call, WhatsApp, or use the online booking form. You can also upload your prescription for assistance.",
  },
  {
    question: "When will I receive my reports?",
    answer:
      "Many routine tests are ready same day or next day. Some tests take longer. Timelines are confirmed at booking.",
  },
  {
    question: "Which areas do you serve for home collection?",
    answer:
      "Vashi, Sanpada, Kopar Khairane, Turbhe, Ghansoli, Nerul, Juinagar, APMC area and nearby Navi Mumbai areas.",
  },
];

const services = [
  {
    icon: FlaskConical,
    title: "Blood Tests",
    description: "Routine and specialised blood tests, with clear guidance on fasting and preparation.",
    href: "/tests",
    cta: "Browse tests",
  },
  {
    icon: ClipboardList,
    title: "Health Packages",
    description: "Full-body checkups, diabetes, thyroid, senior citizen and wellness panels.",
    href: "/packages",
    cta: "View packages",
  },
  {
    icon: Home,
    title: "Home Collection",
    description: "A collector from the lab visits your home in Vashi and nearby areas at a time that suits you.",
    href: "/home-sample-collection",
    cta: "Book a visit",
  },
  {
    icon: FileUp,
    title: "Upload Prescription",
    description: "Send a photo of your doctor's prescription and we'll identify the tests and help you book.",
    href: "/upload-prescription",
    cta: "Upload now",
  },
];

const homeSteps = [
  { title: "Choose a test or send your prescription", text: "Pick from the catalogue, or share a photo of your prescription and we'll identify the tests." },
  { title: "Pick a convenient slot", text: "The team confirms your time, address and any fasting instructions by phone or WhatsApp." },
  { title: "Sample collected, report sent digitally", text: "Your report arrives as a secure link on WhatsApp or by email when it's ready." },
];

const reportPoints = [
  { icon: Link2, title: "Secure download links", desc: "Each report link is unique to you and can be revoked by the lab if it's shared by mistake." },
  { icon: User, title: "Patient sign-in", desc: "Sign in with your email to see every report linked to your account in one place." },
  { icon: ShieldCheck, title: "Shared by the lab team", desc: "Reports are released by Nova staff after processing, never sent automatically." },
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

      {/* Find a test */}
      <Section tone="canvas" className="border-t border-line">
        <Container>
          <div className="grid gap-10 lg:grid-cols-[0.8fr_1.6fr] lg:items-start lg:gap-16">
            <SectionHeader
              eyebrow="Find a test"
              title="Know what you need? Start here."
              description="Search 20+ common tests to see sample type and preparation. Not sure which test? Upload your prescription and the team will tell you."
            />
            <TestSearch tests={tests} popular={siteConfig.popularTests} />
          </div>
        </Container>
      </Section>

      {/* Services */}
      <Section tone="surface">
        <Container>
          <SectionHeader
            eyebrow="How we can help"
            title="Testing that fits around your day"
            description="Walk in to the lab, book a home visit, or send a prescription and let the team handle the rest."
          />
          <ul className="mt-12 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {services.map((s) => {
              const Icon = s.icon;
              return (
                <li key={s.href} className="bg-surface">
                  <Link
                    href={s.href}
                    className="group flex h-full flex-col p-6 transition-colors hover:bg-canvas sm:p-7"
                  >
                    <span className="grid size-11 place-items-center rounded-md bg-teal-50 text-accent">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-6 text-lg font-semibold text-fg">{s.title}</h3>
                    <p className="mt-2 flex-1 text-[0.9375rem] leading-7 text-fg-muted">{s.description}</p>
                    <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
                      {s.cta}
                      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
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
              <Button href="/home-sample-collection" variant="inverse" size="lg" trailingIcon={<ArrowRight />}>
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
        <Container className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-20">
          <div>
            <SectionHeader
              eyebrow="Your reports"
              title="Reports on your phone, without the paperwork"
              description="When your report is ready, the lab sends a secure download link by WhatsApp or email. Registered patients can also sign in to see every report linked to their email."
            />
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button href="/patient/login" icon={<FileText />}>
                Sign in to your reports
              </Button>
              <Button href="/reports" variant="secondary">
                Open a report link
              </Button>
            </div>
          </div>
          <ul className="grid gap-px overflow-hidden rounded-lg border border-line bg-line">
            {reportPoints.map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex gap-4 bg-surface p-6">
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-muted text-accent">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-semibold text-fg">{title}</h3>
                  <p className="mt-1 text-[0.9375rem] leading-7 text-fg-muted">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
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
