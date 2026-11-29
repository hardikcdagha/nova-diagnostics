import type { Metadata } from "next";
import { FeedbackProvider } from "@/components/ds";
import { PatientShell } from "@/components/patient/PatientShell";

export const metadata: Metadata = {
  title: "Patient portal",
  robots: { index: false, follow: false },
};

export default function PatientLayout({ children }: { children: React.ReactNode }) {
  return (
    <PatientShell>
      <FeedbackProvider>{children}</FeedbackProvider>
    </PatientShell>
  );
}
