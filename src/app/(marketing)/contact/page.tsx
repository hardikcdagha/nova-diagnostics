import type { Metadata } from "next";
import { ArrowUpRight, Mail, MessageCircle, Navigation, Phone } from "lucide-react";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { ContactForm } from "@/components/forms/ContactForm";
import { hasValue, siteConfig } from "@/config/site";
import { getCallUrl, getDoctorCallUrl, getDirectionsUrl, getWhatsappUrl, safeJsonLd } from "@/lib/utils";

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
    openingHours: ["Mo-Sa 08:00-22:00", "Su 08:00-13:00"],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <div className="nova-info nova-contact">
        <Breadcrumbs items={[{ label: "Contact" }]} />
        <div className="nova-contact-grid">
          <div>
            <h1>Contact the lab</h1>
            <address>{siteConfig.address.replace("Sector-14", "Sector 14")}</address>
            <a href={getDirectionsUrl()} className="nova-directions" target="_blank" rel="noopener noreferrer">
              <Navigation size={18} aria-hidden /> Get directions
            </a>
            <a href="#book" className="nova-directions nova-request-link">Send a request ↓</a>
            <p className="nova-hours">{hasValue(siteConfig.timings) ? siteConfig.timings : "Call or WhatsApp to confirm today’s hours."}</p>
            <div className="nova-channels">
              <a href={getCallUrl()}><Phone aria-hidden />Call {siteConfig.displayPhone}<ArrowUpRight aria-hidden /></a>
              <a href={getWhatsappUrl()} target="_blank" rel="noopener noreferrer">
                <MessageCircle aria-hidden />WhatsApp Nova<ArrowUpRight aria-hidden />
              </a>
              {hasValue(siteConfig.email) && (
                <a href={`mailto:${siteConfig.email}`}><Mail aria-hidden />{siteConfig.email}<ArrowUpRight aria-hidden /></a>
              )}
            </div>
            <section aria-labelledby="doctors" className="nova-doctors">
              <h2 id="doctors">Doctor enquiries</h2>
              <p>For professional enquiries only. For bookings, call the lab.</p>
              {siteConfig.doctors.map(doctor => (
                <a key={doctor.name} href={getDoctorCallUrl(doctor.phone)}>
                  <span>{doctor.name}</span><span>{doctor.displayPhone}</span>
                </a>
              ))}
            </section>
          </div>
          <section id="book" aria-labelledby="request-title">
            <h2 id="request-title">Send a request</h2>
            <p>Use this form for questions and quotes. To choose tests and an appointment, <a className="text-accent underline" href="/book/">book a test online</a>.</p>
            <ContactForm />
          </section>
        </div>
        <p className="nova-emergency">In a medical emergency, call <a href="tel:112">112</a> or go to the nearest hospital.</p>
      </div>
    </>
  );
}
