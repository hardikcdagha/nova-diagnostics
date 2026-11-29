import type { Metadata } from "next";
import { ArrowRight, Check, MapPinned, MessageCircle } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { PackageCard } from "@/components/PackageCard";
import { TestCard } from "@/components/TestCard";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { MapBlock } from "@/components/ui/MapBlock";
import { packages } from "@/data/packages";
import { getTestBySlug } from "@/data/tests";
import { siteConfig } from "@/config/site";
import { getDirectionsUrl, getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pathology Lab in Vashi, Navi Mumbai",
  description:
    "Nova Diagnostics is a pathology lab in Vashi, Navi Mumbai for blood tests, health packages, home sample collection, prescription upload support and digital reports.",
  alternates: {
    canonical: "/pathology-lab-in-vashi",
  },
};

const offerings = [
  "Blood tests and routine profiles",
  "Health packages and full body checkups",
  "Home sample collection nearby",
  "Digital reports by secure link or email",
  "Help reading your prescription",
  "Walk-in sample collection at the lab",
];

const faqs = [
  {
    question: "Does Nova Diagnostics offer blood tests in Vashi?",
    answer:
      "Yes. Nova Diagnostics supports routine blood tests, health packages and prescription-based testing requests in Vashi.",
  },
  {
    question: "Can I request home sample collection near Vashi?",
    answer:
      "Home sample collection can be requested in Vashi and nearby Navi Mumbai areas, subject to slot availability.",
  },
  {
    question: "Can I get directions to the lab?",
    answer:
      "Yes. Use the Get Directions button to open the lab location in Google Maps and get turn-by-turn directions.",
  },
  {
    question: "Are digital reports available?",
    answer:
      "Yes. When your report is ready, the lab sends a secure download link by WhatsApp or email. Registered patients can also sign in to see their reports.",
  },
];

export default function PathologyLabInVashiPage() {
  const highlightedTests = [
    "cbc",
    "thyroid-profile",
    "hba1c",
    "lipid-profile",
    "vitamin-d",
    "urine-routine",
  ]
    .flatMap((slug) => {
      const test = getTestBySlug(slug);
      return test ? [test] : [];
    });

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Pathology lab in Vashi" }]}
        eyebrow="Local pathology lab"
        title="Pathology lab in Vashi, Navi Mumbai"
        description="Book blood tests, health packages and home sample collection with Nova Diagnostics in Sector 14, Vashi. Call or WhatsApp the lab to confirm preparation and timing."
        actions={
          <>
            <Button href={getWhatsappUrl("Hello Nova Diagnostics, I am looking for a pathology lab in Vashi.")} icon={<MessageCircle />}>
              WhatsApp the lab
            </Button>
            <Button href={getDirectionsUrl()} variant="secondary" icon={<MapPinned />}>
              Get directions
            </Button>
          </>
        }
      />

      <Section>
        <Container className="grid gap-12 lg:grid-cols-2 lg:gap-20">
          <SectionHeader
            eyebrow="What you can book"
            title="Tests, checkups and home visits from one local lab"
            description="Walk in to the lab in Sector 14, or book a home collection anywhere in Vashi and nearby areas."
          />
          <ul className="grid gap-3 sm:grid-cols-2">
            {offerings.map((item) => (
              <li key={item} className="flex items-start gap-3 rounded-md border border-line bg-surface px-4 py-3.5 text-[0.9375rem] text-fg">
                <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      <Section tone="surface" className="border-y border-line">
        <Container>
          <SectionHeader
            eyebrow="Popular tests"
            title="Common tests patients ask for"
            size="md"
            actions={
              <Button href="/tests" variant="secondary" trailingIcon={<ArrowRight />}>
                All tests
              </Button>
            }
          />
          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {highlightedTests.map((test) => (
              <TestCard key={test.slug} test={test} />
            ))}
          </div>
        </Container>
      </Section>

      <Section>
        <Container>
          <SectionHeader
            eyebrow="Health packages"
            title="Preventive checkups for local families"
            size="md"
            actions={
              <Button href="/packages" variant="secondary" trailingIcon={<ArrowRight />}>
                All packages
              </Button>
            }
          />
          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {packages.slice(0, 3).map((healthPackage) => (
              <PackageCard key={healthPackage.slug} healthPackage={healthPackage} />
            ))}
          </div>
        </Container>
      </Section>

      <Section tone="surface" className="border-y border-line">
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-16">
          <SectionHeader
            eyebrow="Location"
            title="Nova Diagnostics, Vashi"
            description={`Home collection covers ${siteConfig.serviceAreas.filter((a) => !a.startsWith("Nearby")).join(", ")} and nearby areas.`}
            size="md"
          />
          <MapBlock />
        </Container>
      </Section>

      <Section>
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <SectionHeader eyebrow="Questions" title="About the lab" size="md" />
          <FAQAccordion items={faqs} />
        </Container>
      </Section>
    </>
  );
}
