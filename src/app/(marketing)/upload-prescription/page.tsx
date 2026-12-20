import type { Metadata } from "next";
import { PrescriptionUploadForm } from "@/components/forms/PrescriptionUploadForm";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";

export const metadata: Metadata = {
  title: "Upload Prescription",
  description:
    "Upload your prescription request to Nova Diagnostics in Vashi and get help identifying required tests and booking options.",
  alternates: {
    canonical: "/upload-prescription",
  },
};

export default function UploadPrescriptionPage() {
  return (
    <div className="nova-info nova-upload">
      <Breadcrumbs items={[{ label: "Upload prescription" }]} />
      <h1>Upload your prescription</h1>
      <p className="text-fg-muted">We’ll check which tests you need and contact you about prices, preparation and booking.</p>
      <div id="upload">
        <PrescriptionUploadForm />
      </div>
      <p className="nova-emergency">In a medical emergency, call <a href="tel:112">112</a> or go to the nearest hospital.</p>
    </div>
  );
}
