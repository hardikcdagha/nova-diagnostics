import type { Metadata } from "next";
import { FileUp, Home, MessageCircle, ShieldCheck } from "lucide-react";
import { Button, Container, Section } from "@/components/ds";
import { PrescriptionUploadForm } from "@/components/forms/PrescriptionUploadForm";
import { PageHeader } from "@/components/marketing/PageHeader";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Upload Prescription",
  description:
    "Upload your prescription request to Nova Diagnostics in Vashi and get help identifying required tests and booking options.",
  alternates: {
    canonical: "/upload-prescription",
  },
};

const steps: Array<[string, string]> = [
  ["Upload a photo or PDF", "Any clear photo of your doctor's prescription works."],
  ["The team reads it", "We identify the tests and check preparation and price."],
  ["We contact you to book", "By WhatsApp, phone or email, whichever you choose."],
];

export default function UploadPrescriptionPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: "Upload prescription" }]}
        eyebrow="Prescription help"
        title="Send your prescription, we'll handle the rest"
        description="Can't read the test names, or not sure what to book? Upload your prescription and the lab team will tell you exactly what's needed."
        actions={
          <>
            <Button href="#upload" icon={<FileUp />}>
              Upload now
            </Button>
            <Button
              href={getWhatsappUrl("Hello Nova Diagnostics, I need help with tests on my prescription.")}
              variant="secondary"
              icon={<MessageCircle />}
            >
              Send on WhatsApp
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
        <Container className="grid gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16">
          <div id="upload" className="scroll-mt-24">
            <h2 className="font-display text-display-md font-medium text-fg">Upload your prescription</h2>
            <p className="mb-6 mt-2 text-[0.9375rem] leading-7 text-fg-muted">
              Stored privately and seen only by the lab team.
            </p>
            <PrescriptionUploadForm />
          </div>
          <div className="flex flex-col gap-6">
            <div className="rounded-lg border border-line bg-surface p-6 shadow-xs">
              <span className="grid size-11 place-items-center rounded-md bg-teal-50 text-accent">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-fg">Your privacy</h2>
              <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">
                Your prescription is used only to identify tests and help you book. It isn&apos;t shared outside the lab.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-6 shadow-xs">
              <span className="grid size-11 place-items-center rounded-md bg-teal-50 text-accent">
                <Home className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold text-fg">Want the sample collected at home?</h2>
              <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">
                Mention it in the notes, or book a home visit directly and attach the prescription there.
              </p>
              <Button href="/home-sample-collection" variant="link" className="mt-3">
                Book home collection
              </Button>
            </div>
            <DisclaimerBox>
              Share only what&apos;s needed to identify the tests. In a medical emergency, call 112 or go to the nearest hospital.
            </DisclaimerBox>
          </div>
        </Container>
      </Section>
    </>
  );
}
