import type { Metadata } from "next";
import { BookingFlow } from "@/components/booking/BookingFlow";

export const metadata: Metadata = {
  title: "Book a test",
  description:
    "Check test prices, book a visit at Nova Diagnostics in Vashi or request free home collection in covered areas.",
  alternates: { canonical: "/book" },
};

export default function BookPage() {
  return <BookingFlow />;
}
