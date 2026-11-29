import type { Metadata } from "next";
import type { LucideIcon } from "lucide-react";
import { CalendarCheck, Check, ClipboardList, Home, MessageCircle, ShieldCheck, UserRound } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { HomeCollectionForm } from "@/components/forms/HomeCollectionForm";
import { PageHeader } from "@/components/marketing/PageHeader";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { TrustBadge } from "@/components/ui/TrustBadge";
import { siteConfig } from "@/config/site";
import { getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Blood Test at Home in Vashi",
  description:
    "Book convenient home sample collection for blood tests and health packages with Nova Diagnostics in Vashi and nearby Navi Mumbai areas.",
  alternates: {
    canonical: "/home-sample-collection",
  },
};

const whoShouldUse: Array<[string, LucideIcon]> = [
  ["Senior citizens", UserRound],
  ["Busy professionals", CalendarCheck],
  ["Families", Home],
  ["Patients needing regular monitoring", ClipboardList],
  ["People preferring convenience", ShieldCheck],
];

const steps: Array<[string, string]> = [
  ["Request a slot", "Use the form or WhatsApp with your test names or prescription."],
  ["The team confirms", "We confirm the time, address and any fasting instructions."],
  ["Sample collected at home", "Your report is sent as a secure link when it's ready."],
];

const checklist = [
  "Keep prescription ready if available",
  "Confirm fasting requirement",
  "Keep the patient's ID and contact details handy",
  "Drink water unless fasting instructions say otherwise",
];

const faqs = [
  {
    question: "Which areas do you cover for home collection?",
    answer:
      "Home collection can be requested in Vashi, Sanpada, Kopar Khairane, Turbhe, Ghansoli, Nerul, Juinagar, APMC area and nearby Navi Mumbai areas. Availability depends on slot and route.",
  },
  {
    question: "Can I book home collection without knowing test names?",
    answer:
      "Yes. Upload your prescription or describe the required tests, and the team can help coordinate the list.",
  },
  {
    question: "Do I need to fast before home collection?",
    answer:
      "Fasting requirements depend on the test. Lipid Profile requires 12–14 hours fasting, Full Body Checkup requires 12 hours fasting, and Post Prandial Blood Sugar is collected 2 hours after a meal. Many other routine tests do not require fasting. Our team will confirm exact preparation instructions before the visit.",
  },
  {
    question: "Are uploaded prescriptions stored?",
    answer:
      "Prescriptions you upload are stored privately and used only by the lab team to identify tests and coordinate your booking.",
  },
];

export default function HomeSampleCollectionPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Home sample collection" }]}
        eyebrow="Home sample collection"
        title="Blood tests at home, across Vashi and nearby"
        description="Request a slot and the lab team confirms the time, address and any fasting instructions before a collector visits. Reports arrive on your phone."
        actions={
          <>
            <Button href="#book" icon={<CalendarCheck />}>
              Request a slot
            </Button>
            <Button
              href={getWhatsappUrl("Hello Nova Diagnostics, I would like to book home sample collection.")}
              variant="secondary"
              icon={<MessageCircle />}
            >
              Book on WhatsApp
            </Button>
          </>
        }
        aside={
          <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-canvas">
            {steps.map(([title, desc], i) => (
              <li key={title} className="flex gap-4 px-5 py-4">
                <span className="font-display text-2xl font-medium leading-none text-accent" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <p className="font-semibold text-fg">{title}</p>
                  <p className="mt-0.5 text-sm leading-6 text-fg-muted">{desc}</p>
                </div>
              </li>
            ))}
          </ol>
        }
      />

      <Section>
        <Container className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <div id="book" className="scroll-mt-24 lg:col-start-2 lg:row-start-1">
            <h2 className="font-display text-display-md font-medium text-fg">Request a home collection</h2>
            <p className="mb-6 mt-2 text-[0.9375rem] leading-7 text-fg-muted">
              We&apos;ll call or WhatsApp you to confirm. Nothing is booked until the team confirms with you.
            </p>
            <HomeCollectionForm />
          </div>
          <div className="flex flex-col gap-10 lg:col-start-1 lg:row-start-1">
            <div>
              <h2 className="font-display text-display-md font-medium text-fg">Areas we cover</h2>
              <ul className="mt-5 flex flex-wrap gap-2">
                {siteConfig.serviceAreas.map((area) => (
                  <li key={area} className="rounded-full border border-line-strong bg-surface px-3 py-1.5 text-sm text-fg-muted">
                    {area}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm leading-6 text-fg-subtle">Slots depend on route and availability. The team confirms before the visit.</p>
            </div>
            <div>
              <h2 className="font-display text-display-md font-medium text-fg">Before the visit</h2>
              <ul className="mt-5 grid gap-3">
                {checklist.map((item) => (
                  <li key={item} className="flex gap-3 text-[0.9375rem] leading-7 text-fg-muted">
                    <Check className="mt-1 size-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="font-display text-display-md font-medium text-fg">Especially helpful for</h2>
              <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {whoShouldUse.map(([label, Icon]) => (
                  <li key={label}>
                    <TrustBadge label={label} icon={Icon} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Container>
      </Section>

      <Section tone="surface" className="border-t border-line">
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
          <SectionHeader eyebrow="Questions" title="Home collection questions" size="md" />
          <FAQAccordion items={faqs} />
        </Container>
      </Section>
    </>
  );
}
