import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { Button, Container, Section } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { PackageCard } from "@/components/PackageCard";
import { CTASection } from "@/components/ui/CTASection";
import { packages } from "@/data/packages";
import { getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Health Packages in Vashi",
  description:
    "Explore preventive health packages at Nova Diagnostics in Vashi, including full body checkup, diabetes care, thyroid care, senior citizen and wellness packages.",
  alternates: {
    canonical: "/packages",
  },
};

export default function PackagesPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Health packages" }]}
        eyebrow="Health packages"
        title="Preventive checkups, grouped sensibly"
        description="Routine, diabetes, thyroid, senior citizen and women's wellness checkups. Call or WhatsApp the lab for current prices and preparation."
        actions={
          <>
            <Button href="/contact/?test=Health%20package#book">Ask about a package</Button>
            <Button
              href={getWhatsappUrl("Hello Nova Diagnostics, I would like to know about health packages.")}
              variant="secondary"
              icon={<MessageCircle />}
            >
              WhatsApp
            </Button>
          </>
        }
      />

      <Section>
        <Container className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {packages.map((healthPackage) => (
            <PackageCard key={healthPackage.slug} healthPackage={healthPackage} />
          ))}
        </Container>
      </Section>

      <CTASection
        title="Not sure which package suits you?"
        description="Tell us your age, any symptoms and your doctor's advice. The team will suggest a sensible option."
        primaryHref="/contact/#book"
        primaryLabel="Ask the lab"
      />
    </>
  );
}
