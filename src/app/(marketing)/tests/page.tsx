import type { Metadata } from "next";
import { VisitDirectory } from "@/components/VisitDirectory";

export const metadata: Metadata = {
  title: "Tests in Vashi",
  description:
    "Search blood tests, diabetes tests, thyroid tests, vitamin tests, liver, kidney, fever and urine tests at Nova Diagnostics in Vashi, Navi Mumbai.",
  alternates: {
    canonical: "/tests",
  },
};

export default function TestsPage() {
  return <VisitDirectory kind="tests" />;
}
