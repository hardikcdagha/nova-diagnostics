import type { Metadata } from "next";
import { VisitDirectory } from "@/components/VisitDirectory";

export const metadata: Metadata = {
  title: "Health Packages in Vashi",
  description:
    "Explore preventive health packages at Nova Diagnostics in Vashi, including full body checkup, diabetes care, thyroid care, senior citizen and wellness packages.",
  alternates: {
    canonical: "/packages",
  },
};

export default function PackagesPage() {
  return <VisitDirectory kind="packages" />;
}
