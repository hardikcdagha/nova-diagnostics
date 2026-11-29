import type { Metadata } from "next";
import { PatientShell } from "@/components/patient/PatientShell";

export const metadata: Metadata = {
  title: "Your report",
  robots: { index: false, follow: false },
};

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return <PatientShell label="Your report">{children}</PatientShell>;
}
