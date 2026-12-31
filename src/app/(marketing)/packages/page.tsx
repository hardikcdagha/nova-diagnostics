import type { Metadata } from "next";
import { VisitDirectory } from "@/components/VisitDirectory";

export const metadata: Metadata = {
  title: "Health Packages in Vashi",
  description:
    "See prices, check included tests and book Nova Diagnostics’ basic, full body, diabetes, thyroid, senior citizen and fever packages in Vashi.",
  alternates: {
    canonical: "/packages",
  },
};

export default function PackagesPage() {
  return <VisitDirectory kind="packages" />;
}
