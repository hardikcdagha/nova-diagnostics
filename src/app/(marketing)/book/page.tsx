import type { Metadata } from "next";
import { BookingFlow } from "@/components/booking/BookingFlow";

export const metadata: Metadata = {
  title: "Book a test",
  description:
    "Book a blood test or health package with home sample collection in Vashi and nearby Navi Mumbai. Choose your tests, address, date and time.",
  alternates: { canonical: "/book" },
};

export default function BookPage() {
  return <BookingFlow />;
}
