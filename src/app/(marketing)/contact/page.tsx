import type { Metadata } from "next";
import { Mail, MessageCircle, Phone } from "lucide-react";
import { Button, Container, Section } from "@/components/ds";
import { ContactForm } from "@/components/forms/ContactForm";
import { PageHeader } from "@/components/marketing/PageHeader";
import { DisclaimerBox } from "@/components/ui/DisclaimerBox";
import { MapBlock } from "@/components/ui/MapBlock";
import { hasValue, siteConfig } from "@/config/site";
import { getCallUrl, getDoctorCallUrl, getWhatsappUrl, safeJsonLd } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Contact Nova Diagnostics",
  description:
    "Contact Nova Diagnostics in Vashi, Navi Mumbai for test booking, home sample collection, prescription upload help, packages and directions.",
  alternates: {
    canonical: "/contact",
  },
};

export default function ContactPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "MedicalBusiness",
    name: siteConfig.businessName,
    url: siteConfig.url,
    telephone: siteConfig.phone,
    address: {
      "@type": "PostalAddress",
      streetAddress: siteConfig.address,
      addressLocality: "Navi Mumbai",
      addressRegion: siteConfig.state,
      postalCode: siteConfig.postalCode,
      addressCountry: siteConfig.country,
    },
    areaServed: siteConfig.serviceAreas,
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <PageHeader
        breadcrumbs={[{ label: "Contact" }]}
        eyebrow="Contact the lab"
        title="Book a test, ask a question, or find us"
        description="Send a request below and the team will call or WhatsApp you back. For the quickest answer, call or WhatsApp the lab directly."
        actions={
          <>
            <Button href={getCallUrl()} icon={<Phone />}>
              Call {siteConfig.displayPhone}
            </Button>
            <Button href={getWhatsappUrl()} variant="secondary" icon={<MessageCircle />}>
              WhatsApp
            </Button>
          </>
        }
      />

      <Section>
        <Container className="grid grid-cols-1 gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <div id="book" className="scroll-mt-24">
            <h2 className="font-display text-display-md font-medium text-fg">Send a booking request</h2>
            <p className="mb-6 mt-2 text-[0.9375rem] leading-7 text-fg-muted">
              Takes a minute. We&apos;ll confirm the slot, price and preparation with you.
            </p>
            <ContactForm />
          </div>

          <div className="flex flex-col gap-6">
            <MapBlock compact />
            {hasValue(siteConfig.email) ? (
              <a
                href={`mailto:${siteConfig.email}`}
                className="flex items-center gap-4 rounded-lg border border-line bg-surface p-5 shadow-xs transition-colors hover:border-line-strong"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
                  <Mail className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm text-fg-subtle">Email</span>
                  <span className="block truncate font-medium text-fg">{siteConfig.email}</span>
                </span>
              </a>
            ) : null}
            <div className="rounded-lg border border-line bg-surface p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-fg" id="doctors">Doctor enquiries</h2>
              <p className="mt-1 text-sm leading-6 text-fg-muted">
                For medical or professional matters. Please use the main lab number for bookings.
              </p>
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {siteConfig.doctors.map((doctor) => (
                  <li key={doctor.name}>
                    <a href={getDoctorCallUrl(doctor.phone)} className="flex items-center justify-between gap-4 py-3 text-sm hover:text-accent">
                      <span className="font-medium text-fg">{doctor.name}</span>
                      <span className="tabular text-fg-muted">{doctor.displayPhone}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <DisclaimerBox>
              Nova Diagnostics is a pathology laboratory. In a medical emergency, call 112 or go to the nearest hospital.
            </DisclaimerBox>
          </div>
        </Container>
      </Section>
    </>
  );
}
