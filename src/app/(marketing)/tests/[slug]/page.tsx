import { TestPrice } from "@/components/booking/Catalogue";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarCheck, Check, Clock, Droplets, Home, IndianRupee, MessageCircle, Phone, Utensils } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { FactList, PageHeader } from "@/components/marketing/PageHeader";
import { PackageDetails } from "@/components/marketing/PackageDetails";
import { getPackageBySlug } from "@/data/packages";
import { TestCard } from "@/components/TestCard";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { siteConfig } from "@/config/site";
import { getRelatedTests, getTestBySlug, tests } from "@/data/tests";
import { fastingLabel, getCallUrl, getWhatsappUrl, hasPrice } from "@/lib/utils";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return tests.map((test) => ({ slug: test.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const healthPackage = getPackageBySlug(slug);
  if (healthPackage) return {
    title: `${healthPackage.name} Package in Vashi`,
    description: healthPackage.description,
    alternates: { canonical: `/packages/${slug}` },
  };
  const test = getTestBySlug(slug);

  if (!test) {
    return {
      title: "Test Not Found",
    };
  }

  return {
    title: `${test.name}${/test$/i.test(test.name) ? "" : " Test"} in Vashi`,
    description: `Book ${test.name} at Nova Diagnostics in Vashi, Navi Mumbai. Check sample type, fasting requirement, report time and home collection availability.`,
    alternates: {
      canonical: `/tests/${test.slug}`,
    },
  };
}

export default async function TestDetailPage({ params }: PageProps) {
  const { slug } = await params;
  // The booking catalogue treats a shared slug as a package.
  const healthPackage = getPackageBySlug(slug);
  if (healthPackage) return <PackageDetails healthPackage={healthPackage} />;
  const test = getTestBySlug(slug);

  if (!test) {
    notFound();
  }

  const relatedTests = getRelatedTests(test.relatedTests);
  const bookHref = `/book/?item=${test.slug}`;
  const whatsappHref = getWhatsappUrl(`Hello Nova Diagnostics, I would like to book ${test.name}.`);
  const facts = [
    { icon: <Droplets />, label: "Sample", value: test.sampleType },
    { icon: <Utensils />, label: "Fasting", value: fastingLabel(test.fasting) },
    { icon: <Clock />, label: "Report time", value: test.reportTime },
    { icon: <Home />, label: "Home collection", value: test.homeCollection ? "Available in Vashi and nearby" : "Confirm with the lab" },
    ...(hasPrice(test.price) ? [{ icon: <IndianRupee />, label: "Price", value: test.price }] : []),
  ];
  const faqs = [
    {
      question: `Is fasting required for ${test.name}?`,
      answer:
        test.fasting === "Yes"
          ? "Fasting is usually required. The team will confirm exact preparation when you book."
          : test.fasting === "No"
            ? "Fasting is usually not required unless your doctor gives specific instructions."
            : `${test.fasting}. The team will confirm exact preparation when you book.`,
    },
    {
      question: "Can the sample be collected at home?",
      answer: test.homeCollection
        ? "Yes. Home sample collection can be booked in Vashi and nearby areas, subject to slot availability."
        : "Please contact Nova Diagnostics to confirm home collection for this test.",
    },
    {
      question: "How do I book this test?",
      answer: "Use the booking form, WhatsApp or call the lab, or upload your prescription and the team will help.",
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Tests", href: "/tests" }, { label: test.name }]}
        eyebrow={test.category === "Fever/Infection" ? "Fever and infection" : test.category}
        title={test.name}
        description={test.description}
        actions={
          <>
            <Button href={bookHref} icon={<CalendarCheck />}>
              Book this test
            </Button>
            <Button href={whatsappHref} variant="secondary" icon={<MessageCircle />}>
              WhatsApp
            </Button>
          </>
        }
        aside={<div><TestPrice slug={test.slug} /><FactList items={facts} /></div>}
      />

      <Section tone="surface">
        <Container className="grid gap-12 lg:grid-cols-[1fr_20rem] lg:gap-16">
          <article className="flex min-w-0 flex-col gap-12">
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">About this test</h2>
              <p className="mt-4 text-lg leading-8 text-fg-muted">{test.whatIsIt}</p>
            </section>
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">When doctors commonly ask for it</h2>
              <ul className="mt-5 grid gap-3">
                {test.commonlyRecommended.map((item) => (
                  <li key={item} className="flex gap-3 text-[0.9375rem] leading-7 text-fg-muted">
                    <Check className="mt-1 size-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h2 className="font-display text-display-md font-medium text-fg">How to prepare</h2>
              <ol className="mt-5 grid gap-3">
                {test.preparation.map((item, i) => (
                  <li key={item} className="flex gap-4 rounded-md border border-line bg-canvas p-4 text-[0.9375rem] leading-7 text-fg">
                    <span className="tabular grid size-7 shrink-0 place-items-center rounded-full bg-surface text-sm font-semibold text-accent ring-1 ring-line">
                      {i + 1}
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ol>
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
                Tell us when suits you. The team confirms the slot, price and preparation by phone or WhatsApp.
              </p>
              <div className="mt-5 grid gap-3">
                <Button href={getCallUrl()} variant="ghost" block icon={<Phone />}>
                  {siteConfig.displayPhone}
                </Button>
              </div>
              <a
                href={`/home-sample-collection/?test=${encodeURIComponent(test.name)}#book`}
                className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm font-medium text-fg-muted hover:text-accent"
              >
                <Home className="size-4 text-accent" aria-hidden="true" />
                Request a call about home collection
              </a>
            </div>
          </div>
        </Container>
      </Section>

      {relatedTests.length ? (
        <Section className="border-t border-line">
          <Container>
            <SectionHeader title="Often checked alongside" description="Other tests patients commonly review with this one." size="md" />
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {relatedTests.map((relatedTest) => (
                <TestCard key={relatedTest.slug} test={relatedTest} />
              ))}
            </div>
          </Container>
        </Section>
      ) : null}
    </>
  );
}
