import { Clock, MapPin, MessageCircle, Navigation, Phone } from "lucide-react";
import { Button } from "@/components/ds";
import { hasValue, siteConfig } from "@/config/site";
import { getCallUrl, getDirectionsUrl, getWhatsappUrl } from "@/lib/utils";

/**
 * Lab location card: address, contact and directions. Opening hours show
 * once they are filled in src/config/site.ts.
 */
export function MapBlock({ compact = false }: { compact?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-xs">
      <div className={compact ? "p-5" : "p-6 sm:p-8"}>
        <div className="flex items-start gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-md bg-teal-50 text-accent">
            <MapPin className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-fg">Nova Diagnostics, Vashi</h3>
            <p className="mt-1.5 text-[0.9375rem] leading-7 text-fg-muted">{siteConfig.address}</p>
          </div>
        </div>

        <dl className="mt-6 grid gap-4 border-t border-line pt-6 text-sm sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-2 text-fg-subtle">
              <Phone className="size-4 text-accent" aria-hidden />Phone and WhatsApp
            </dt>
            <dd className="mt-1 pl-6 font-medium text-fg">
              <a href={getCallUrl()} className="hover:text-accent">{siteConfig.displayPhone}</a>
            </dd>
          </div>
          <div>
            <dt className="flex items-center gap-2 text-fg-subtle">
              <Clock className="size-4 text-accent" aria-hidden />Timings
            </dt>
            <dd className="mt-1 pl-6 font-medium text-fg">
              {hasValue(siteConfig.timings) ? siteConfig.timings : "Call or WhatsApp to confirm today’s timings."}
            </dd>
          </div>
        </dl>
      </div>

      <div className={`flex flex-wrap gap-3 border-t border-line bg-surface-muted/60 [&_a]:flex-1 [&_a]:min-w-fit ${compact ? "p-4" : "p-5 sm:px-8"}`}>
        <Button href={getDirectionsUrl()} icon={<Navigation />} block>
          Directions
        </Button>
        <Button href={getCallUrl()} variant="secondary" icon={<Phone />} block>
          Call
        </Button>
        <Button href={getWhatsappUrl()} variant="secondary" icon={<MessageCircle />} block>
          WhatsApp
        </Button>
      </div>
    </div>
  );
}
