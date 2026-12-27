import type { Metadata } from "next";
import { RateCard } from "./RateCard";
import "./rates.css";

export const metadata: Metadata = {
  title: "Test and package rates in Vashi",
  description: "Nova Diagnostics rates and patient rights in Marathi, Hindi and English.",
  alternates: { canonical: "/rates/" },
};

export default function RatesPage() {
  return <RateCard />;
}
