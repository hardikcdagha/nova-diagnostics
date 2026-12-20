import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ds";
import { HomeCollectionForm } from "@/components/forms/HomeCollectionForm";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { FAQAccordion } from "@/components/ui/FAQAccordion";
import { getWhatsappUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Blood Test at Home in Vashi",
  description:
    "Book convenient home sample collection for blood tests and health packages with Nova Diagnostics in Vashi and nearby Navi Mumbai areas.",
  alternates: {
    canonical: "/home-sample-collection",
  },
};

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
    <div className="nova-info nova-contact">
      <Breadcrumbs items={[{ label: "Home collection" }]} />
      <h1>Home collection</h1>
      <p className="max-w-2xl text-fg-muted">
        Home collection is free in covered areas, with no minimum spend. Nova confirms your tests, preparation and time before the visit.
      </p>
      <Button className="mt-5" href="/book/?visit=home">Choose tests and see prices</Button>
      <div className="nova-contact-grid">
        <section id="book" className="min-w-0 scroll-mt-24">
          <h2 className="mb-5">Request a callback instead</h2>
          <HomeCollectionForm />
        </section>
        <section className="min-w-0">
          <h2 className="mb-4">Before your visit</h2>
          <FAQAccordion items={faqs} />
          <Button className="mt-6" href={getWhatsappUrl("Hello Nova Diagnostics, I have a question about home collection.")}
            variant="secondary" icon={<MessageCircle />}>
            Ask on WhatsApp
          </Button>
        </section>
      </div>
    </div>
  );
}
