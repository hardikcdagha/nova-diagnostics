import type { Metadata } from "next";
import { LegalDocument } from "@/components/marketing/LegalDocument";

export const metadata: Metadata = {
  title: "Terms and Refund Policy",
  description:
    "Booking, cancellation, refund and report-delivery terms for Nova Diagnostics, Vashi, Navi Mumbai.",
  alternates: {
    canonical: "/terms",
  },
};

const terms = [
  {
    title: "Website information",
    body: "Information on this website is for general awareness and should not be treated as medical advice.",
  },
  {
    title: "Medical decisions",
    body: "Medical decisions should be taken with qualified doctors. Nova Diagnostics does not provide emergency medical care through this website.",
  },
  {
    title: "Booking confirmation",
    body: "Booking requests are subject to confirmation by the lab team, test availability, location and time slot.",
  },
  {
    title: "Prices",
    body: "Prices may change and should be confirmed with the lab before sample collection or visit.",
  },
  {
    title: "Home collection",
    body: "Home collection availability depends on patient location, route planning and available slots.",
  },
  {
    title: "Refunds and cancellations",
    body: "For cancellation or rescheduling requests, please contact Nova Diagnostics directly via call or WhatsApp. Refund decisions are subject to lab policy.",
  },
  {
    title: "Digital report delivery",
    body: "Reports may be delivered digitally through secure links sent by WhatsApp to your registered mobile number, or by email. Secure report links are private — do not share them unless you wish another person to access your report. Nova Diagnostics is not responsible for unauthorised access arising from sharing of report links.",
  },
  {
    title: "Patient portal",
    body: "The patient portal allows registered patients to view and download their reports online. Access requires a valid email address registered at the time of testing. Nova Diagnostics staff can assist with portal access issues.",
  },
  {
    title: "Data and consent",
    body: "By using Nova Diagnostics services, you consent to Nova Diagnostics processing your name, phone number, email, and test details for report delivery and patient support. Access to reports is logged for security purposes. Please review our Privacy Policy for full details.",
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      crumb="Terms"
      eyebrow="Terms and refund policy"
      title="Booking, cancellation and website terms"
      description="Please read these terms before booking tests, using home collection or uploading a prescription through this website."
      sections={terms}
      footnote="In a medical emergency, call 112 or go to the nearest hospital."
    />
  );
}
