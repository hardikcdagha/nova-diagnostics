import type { Metadata } from "next";
import Link from "next/link";
import { Navigation, Phone } from "lucide-react";
import { Button } from "@/components/ds";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { hasValue, siteConfig } from "@/config/site";
import { getCallUrl, getDirectionsUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pathology Lab in Vashi, Navi Mumbai",
  description:
    "Nova Diagnostics is a pathology lab in Vashi, Navi Mumbai for blood tests, health packages, home sample collection, prescription upload support and digital reports.",
  alternates: {
    canonical: "/pathology-lab-in-vashi",
  },
};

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
  return (
    <div className="nova-info nova-visit">
      <Breadcrumbs items={[{ label: "Visit us" }]} />
      <div className="nova-contact-grid">
        <div>
          <h1>Visit Nova in Vashi</h1>
          <address>{siteConfig.address.replace("Sector-14", "Sector 14")}</address>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button href={getDirectionsUrl()} icon={<Navigation />}>Get directions</Button>
            <Button href={getCallUrl()} variant="secondary" icon={<Phone />}>Call the lab</Button>
          </div>
          <h2 className="mt-8">Before you visit</h2>
          <p className="mt-2 text-fg-muted">
            {hasValue(siteConfig.timings) ? siteConfig.timings : "Call to confirm opening hours."}{" "}
            <Link href="/tests/" className="text-accent underline">Find your test</Link> to check preparation and sample requirements.
          </p>
          <Link className="nova-more" href="/home-sample-collection/">Request home collection instead</Link>
        </div>
        <section>
          <h2 className="mb-5">Visiting the lab</h2>
          <FAQAccordion items={faqs} />
        </section>
      </div>
    </div>
  );
}
