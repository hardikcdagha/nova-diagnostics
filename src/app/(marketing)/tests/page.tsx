import type { Metadata } from "next";
import { FileUp, MessageCircle } from "lucide-react";
import { Button, Container, Section } from "@/components/ds";
import { PageHeader } from "@/components/marketing/PageHeader";
import { TestExplorer } from "@/components/TestExplorer";
import { CTASection } from "@/components/ui/CTASection";
import { tests } from "@/data/tests";
import { getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Tests in Vashi",
  description:
    "Search blood tests, diabetes tests, thyroid tests, vitamin tests, liver, kidney, fever and urine tests at Nova Diagnostics in Vashi, Navi Mumbai.",
  alternates: {
    canonical: "/tests",
  },
};

export default function TestsPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Tests" }]}
        eyebrow="Test catalogue"
        title="Find your test before you book"
        description="Check sample type, fasting and report time for common blood, thyroid, diabetes, vitamin, liver, kidney and urine tests. Call or WhatsApp the lab for current prices."
        actions={
          <>
            <Button href="/upload-prescription" icon={<FileUp />}>
              Upload prescription
            </Button>
            <Button
              href={getWhatsappUrl("Hello Nova Diagnostics, I would like help booking a test.")}
              variant="secondary"
              icon={<MessageCircle />}
            >
              Ask on WhatsApp
            </Button>
          </>
        }
      />

      <Section>
        <Container>
          <TestExplorer tests={tests} />
        </Container>
      </Section>

      <CTASection
        title="Not sure which test you need?"
        description="Send a photo of your prescription and the team will list the tests, explain preparation and help you book."
        primaryHref="/upload-prescription"
        primaryLabel="Upload prescription"
      />
    </>
  );
}
