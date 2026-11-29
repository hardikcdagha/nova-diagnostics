import type { Metadata } from "next";
import { PatientShell } from "@/components/patient/PatientShell";

export const metadata: Metadata = {
  title: "Find your report",
  robots: { index: false, follow: false },
};

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return <PatientShell label="Find your report">{children}</PatientShell>;
}
