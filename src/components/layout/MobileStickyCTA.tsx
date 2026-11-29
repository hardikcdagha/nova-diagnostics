"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarCheck, MessageCircle, Phone } from "lucide-react";
import { getCallUrl, getWhatsappUrl } from "@/lib/utils";

/** Bottom action bar on phones: the three ways patients actually book. */
export function MobileStickyCTA() {
  // The booking page has its own Continue button; a second "Book a test" bar would cover it.
  if (usePathname()?.startsWith("/book")) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgb(6_26_51/0.06)] backdrop-blur-md lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-[1fr_1fr_1.4fr] gap-2">
        <a
          href={getCallUrl()}
          className="flex min-h-12 items-center justify-center gap-2 rounded-md border border-line-strong bg-surface text-sm font-semibold text-fg"
        >
          <Phone className="size-4 text-accent" aria-hidden="true" />
          Call
        </a>
        <a
          href={getWhatsappUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-12 items-center justify-center gap-2 rounded-md border border-line-strong bg-surface text-sm font-semibold text-fg"
        >
          <MessageCircle className="size-4 text-accent" aria-hidden="true" />
          WhatsApp
        </a>
        <Link
          href="/book/"
          className="flex min-h-12 items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-fg-inverse"
        >
          <CalendarCheck className="size-4" aria-hidden="true" />
          Book a test
        </Link>
      </div>
    </div>
  );
}
