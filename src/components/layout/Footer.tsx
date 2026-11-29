import Link from "next/link";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { packages } from "@/data/packages";
import { tests } from "@/data/tests";
import { hasValue, siteConfig } from "@/config/site";
import { getCallUrl, getDirectionsUrl, getWhatsappUrl } from "@/lib/utils";

const columns: Array<{ title: string; links: Array<[string, string]> }> = [
  {
    title: "Book",
    links: [
      ["All tests", "/tests"],
      ["Health packages", "/packages"],
      ["Home sample collection", "/home-sample-collection"],
      ["Upload prescription", "/upload-prescription"],
    ],
  },
  {
    title: "Reports",
    links: [
      ["Patient login", "/patient/login"],
      ["Open a report link", "/reports"],
    ],
  },
  {
    title: "Nova Diagnostics",
    links: [
      ["About the lab", "/about"],
      ["Contact", "/contact"],
      ["Health articles", "/blog"],
      ["Pathology lab in Vashi", "/pathology-lab-in-vashi"],
    ],
  },
];

const linkClass = "text-sm text-fg-muted transition-colors hover:text-fg";

export function Footer() {
  const popularTests = tests.slice(0, 6);
  const popularPackages = packages.slice(0, 3);

  return (
    <footer className="border-t border-line bg-surface pb-24 lg:pb-0">
      <div className="mx-auto w-full max-w-[1200px] px-4 py-14 sm:px-6 md:py-16 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2fr]">
          <div className="max-w-sm">
            <BrandLogo variant="footer" className="w-[150px]" />
            <p className="mt-6 text-sm leading-6 text-fg-muted">
              Blood tests, health checkups, prescription support and home sample collection for families in Vashi and
              across Navi Mumbai.
            </p>

            <ul className="mt-6 flex flex-col gap-3 text-sm">
              <li className="flex gap-3 text-fg-muted">
                <MapPin className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                <a href={getDirectionsUrl()} target="_blank" rel="noopener noreferrer" className="hover:text-fg">
                  {siteConfig.address}
                </a>
              </li>
              <li>
                <a href={getCallUrl()} className="flex gap-3 font-medium text-fg hover:text-accent">
                  <Phone className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                  {siteConfig.displayPhone}
                </a>
              </li>
              <li>
                <a href={getWhatsappUrl()} className="flex gap-3 text-fg-muted hover:text-fg">
                  <MessageCircle className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                  WhatsApp the lab
                </a>
              </li>
              {hasValue(siteConfig.email) ? (
                <li>
                  <a href={`mailto:${siteConfig.email}`} className="flex gap-3 text-fg-muted hover:text-fg">
                    <Mail className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                    {siteConfig.email}
                  </a>
                </li>
              ) : null}
              {hasValue(siteConfig.timings) ? (
                <li className="flex gap-3 text-fg-muted">
                  <Clock className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
                  {siteConfig.timings}
                </li>
              ) : null}
            </ul>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
            {columns.map((col) => (
              <div key={col.title}>
                <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-fg">{col.title}</h2>
                <ul className="mt-4 flex flex-col gap-3">
                  {col.links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} className={linkClass}>
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-fg">Popular</h2>
              <ul className="mt-4 flex flex-col gap-3">
                {popularTests.map((test) => (
                  <li key={test.slug}>
                    <Link href={`/tests/${test.slug}`} className={linkClass}>
                      {test.name}
                    </Link>
                  </li>
                ))}
                {popularPackages.map((p) => (
                  <li key={p.slug}>
                    <Link href={`/packages/${p.slug}`} className={linkClass}>
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-line pt-6 text-xs leading-5 text-fg-subtle md:flex-row md:items-center md:justify-between">
          <p className="max-w-2xl">
            © {new Date().getFullYear()} Nova Diagnostics, Vashi, Navi Mumbai. Information on this website is for general
            awareness and is not a substitute for advice from a qualified doctor.
          </p>
          <div className="flex gap-3">
            <Link href="/privacy-policy" className="-mx-1 inline-flex min-h-6 items-center px-1 hover:text-fg">
              Privacy policy
            </Link>
            <Link href="/terms" className="-mx-1 inline-flex min-h-6 items-center px-1 hover:text-fg">
              Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
