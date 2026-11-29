import { ArrowRight, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ds";
import { siteConfig } from "@/config/site";
import { getCallUrl, getWhatsappUrl } from "@/lib/utils";

type CTASectionProps = {
  title?: string;
  description?: string;
  primaryHref?: string;
  primaryLabel?: string;
};

export function CTASection({
  title = "Book your test with Nova Diagnostics",
  description = "Share your test name or prescription and the team will help with booking, preparation and home collection.",
  primaryHref = "/contact",
  primaryLabel = "Book a test",
}: CTASectionProps) {
  return (
    <section className="py-16 sm:py-20">
      <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl bg-ink-950 px-6 py-12 text-fg-inverse sm:px-12 sm:py-14">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-teal-500/20 blur-3xl"
          />
          <div className="relative grid gap-10 lg:grid-cols-[1.3fr_1fr] lg:items-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-300">
                {siteConfig.area}, {siteConfig.city}
              </p>
              <h2 className="mt-4 text-balance font-display text-display-lg font-medium">{title}</h2>
              <p className="mt-4 max-w-xl text-pretty leading-7 text-ink-200">{description}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap lg:justify-end">
              <Button
                href={primaryHref}
                size="lg"
                trailingIcon={<ArrowRight />}
                variant="inverse"
              >
                {primaryLabel}
              </Button>
              <Button
                href={getWhatsappUrl()}
                size="lg"
                icon={<MessageCircle />}
                variant="inverse-outline"
              >
                WhatsApp
              </Button>
              <Button
                href={getCallUrl()}
                size="lg"
                icon={<Phone />}
                variant="inverse-outline"
              >
                Call
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
