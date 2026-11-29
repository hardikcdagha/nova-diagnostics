import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarCheck, Check, Clock, Home, IndianRupee, MessageCircle, Phone, Users, Utensils } from "lucide-react";
import { Button, Container, Section, SectionHeader } from "@/components/ds";
import { FactList, PageHeader } from "@/components/marketing/PageHeader";
import { PackageCard } from "@/components/PackageCard";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { siteConfig } from "@/config/site";
import { getPackageBySlug, getRelatedPackages, packages } from "@/data/packages";
import { fastingLabel, getCallUrl, getWhatsappUrl, hasPrice } from "@/lib/utils";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return packages.map((healthPackage) => ({ slug: healthPackage.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const healthPackage = getPackageBySlug(slug);

  if (!healthPackage) {
    return {
      title: "Package Not Found",
    };
  }

  return {
    title: `${healthPackage.name}${/package$/i.test(healthPackage.name) ? "" : " Package"} in Vashi`,
    description: `Book ${healthPackage.name} at Nova Diagnostics in Vashi, Navi Mumbai. Check included tests, fasting requirement, report time and home collection availability.`,
    alternates: {
      canonical: `/packages/${healthPackage.slug}`,
    },
  };
}

export default async function PackageDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const healthPackage = getPackageBySlug(slug);

  if (!healthPackage) {
    notFound();
  }

  const relatedPackages = getRelatedPackages(healthPackage.slug);
  const bookHref = `/contact/?test=${encodeURIComponent(healthPackage.name)}#book`;
  const whatsappHref = getWhatsappUrl(`Hello Nova Diagnostics, I would like to book the ${healthPackage.name}.`);
  const facts = [
    { icon: <Users />, label: "Suits", value: healthPackage.idealFor },
    { icon: <Utensils />, label: "Fasting", value: fastingLabel(healthPackage.fasting) },
    { icon: <Clock />, label: "Report time", value: healthPackage.reportTime },
    { icon: <Home />, label: "Home collection", value: "Available in Vashi and nearby" },
    ...(hasPrice(healthPackage.price) ? [{ icon: <IndianRupee />, label: "Price", value: healthPackage.price }] : []),
  ];
  const faqs = [
    {
      question: `Who is the ${healthPackage.name} for?`,
      answer: `${healthPackage.idealFor}. If you're unsure, share your doctor's advice and the team will suggest a suitable option.`,
    },
    {
      question: "Can the samples be collected at home?",
      answer: "Yes. Home sample collection can be booked in Vashi and nearby Navi Mumbai areas, subject to slot availability.",
    },
    {
      question: "How much does it cost?",
      answer: "Call or WhatsApp the lab for the current price. The team will also confirm the exact test list before you book.",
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
            <Button href={bookHref} icon={<CalendarCheck />}>
              Book this package
            </Button>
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
              <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
                An overview of the test groups in this package. The team confirms the exact list when you book.
              </p>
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
                The team confirms preparation and sample timing when you book, especially for sugar and lipid tests.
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

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-lg border border-line bg-canvas p-6">
              <h2 className="text-lg font-semibold text-fg">Book this package</h2>
              <p className="mt-2 text-sm leading-6 text-fg-muted">
                The team confirms the price, test list, preparation and a collection slot that suits you.
              </p>
              <div className="mt-5 grid gap-3">
                <Button href={bookHref} block icon={<CalendarCheck />}>
                  Book this package
                </Button>
                <Button href={whatsappHref} variant="secondary" block icon={<MessageCircle />}>
                  WhatsApp
                </Button>
                <Button href={getCallUrl()} variant="ghost" block icon={<Phone />}>
                  {siteConfig.displayPhone}
                </Button>
              </div>
              <a
                href={`/home-sample-collection/?test=${encodeURIComponent(healthPackage.name)}#book`}
                className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm font-medium text-fg-muted hover:text-accent"
              >
                <Home className="size-4 text-accent" aria-hidden="true" />
                Prefer a home visit? Book home collection
              </a>
            </div>
          </aside>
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
