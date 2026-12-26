import { RequestQuote } from "@/components/booking/Cart";
import { Check, Clock, Home, MessageCircle, Phone, Users, Utensils } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { FactList, PageHeader } from "@/components/marketing/PageHeader";
import { PackagePrice } from "@/components/PackagePrice";
import { PackageCard } from "@/components/PackageCard";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { siteConfig } from "@/config/site";
import { getRelatedPackages, type HealthPackage } from "@/data/packages";
import { fastingLabel, getCallUrl, getWhatsappUrl } from "@/lib/utils";

export function PackageDetails({ healthPackage }: { healthPackage: HealthPackage }) {
  const relatedPackages = getRelatedPackages(healthPackage.slug);

  const whatsappHref = getWhatsappUrl(`Hello Nova Diagnostics, I have a question about the ${healthPackage.name}.`);
  const facts = [
    { icon: <Users />, label: "Suits", value: healthPackage.idealFor },
    { icon: <Utensils />, label: "Fasting", value: fastingLabel(healthPackage.fasting) },
    { icon: <Clock />, label: "Report time", value: healthPackage.reportTime },
    { icon: <Home />, label: "Home collection", value: "Available in Vashi and nearby" },
  ];
  const faqs = [
    {
      question: `Who is the ${healthPackage.name} for?`,
      answer: `${healthPackage.idealFor}. If you're unsure, share your doctor's advice and the team will suggest a suitable option.`,
    },
    {
      question: "Can the samples be collected at home?",
      answer: "Ask Nova to check eligibility for your location and the final test list.",
    },
    {
      question: "How do I book this package?",
      answer: "Select Enquire now or contact Nova by phone or WhatsApp. The team will confirm your appointment and preparation.",
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Health packages", href: "/packages" }, { label: healthPackage.name }]}
        eyebrow="Health package"
        title={healthPackage.name}
        description={healthPackage.description}
        actions={
          <>
            <div className="w-full"><PackagePrice healthPackage={healthPackage} /></div>
            <RequestQuote name={healthPackage.name} label="Enquire now" />
            <Button href={whatsappHref} variant="secondary" icon={<MessageCircle />}>
              WhatsApp
            </Button>
          </>
        }
        aside={<FactList items={facts} />}
      />

      <Section tone="surface">
        <Container className="grid gap-12 lg:grid-cols-[1fr_20rem] lg:gap-16">
          <article className="flex min-w-0 flex-col gap-12">
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">What&apos;s included</h2>
              <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                {healthPackage.includedTests.map((item) => (
                  <li key={item} className="flex gap-3 rounded-md border border-line bg-canvas p-4 text-[0.9375rem] text-fg">
                    <Check className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">Preparation</h2>
              <p className="mt-4 text-lg leading-8 text-fg-muted">
                {healthPackage.fasting === "No"
                  ? "Fasting is generally not required for this package."
                  : healthPackage.fasting === "Yes"
                    ? "Fasting is required for this package."
                    : healthPackage.fasting === "As advised"
                      ? "Whether you need to fast depends on the tests your doctor or the lab recommends."
                      : `${healthPackage.fasting}.`}{" "}
                Nova will confirm preparation and timing when reviewing your enquiry.
              </p>
            </section>
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">Questions</h2>
              <div className="mt-4">
                <FAQAccordion items={faqs} />
              </div>
            </section>
            <DisclaimerBox />
          </article>

          <div className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-lg border border-line bg-canvas p-6">
              <h2 className="text-lg font-semibold text-fg">Need help booking?</h2>
              <p className="mt-2 text-sm leading-6 text-fg-muted">
                Call Nova to arrange a visit or ask about home collection.
              </p>
              <div className="mt-5 grid gap-3">
                <Button href={getCallUrl()} variant="ghost" block icon={<Phone />}>
                  {siteConfig.displayPhone}
                </Button>
              </div>
            </div>
          </div>
        </Container>
      </Section>

      {relatedPackages.length ? (
        <Section className="border-t border-line">
          <Container>
            <SectionHeader title="Other packages" size="md" />
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {relatedPackages.map((relatedPackage) => (
                <PackageCard key={relatedPackage.slug} healthPackage={relatedPackage} />
              ))}
            </div>
          </Container>
        </Section>
      ) : null}
    </>
  );
}
