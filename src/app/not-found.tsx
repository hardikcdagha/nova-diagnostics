import type { Metadata } from "next";
import { ArrowRight, FileText, FlaskConical, Home, Phone } from "lucide-react";
import { Button } from "@/components/ds";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { siteConfig } from "@/config/site";
import { getCallUrl } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

const links = [
  { href: "/tests/", label: "Find a test", icon: FlaskConical },
  { href: "/home-sample-collection/", label: "Book home collection", icon: Home },
  { href: "/patient/login/", label: "Get your reports", icon: FileText },
];

export default function NotFound() {
  return (
    <>
      <Header />
      <main id="main" data-surface="marketing" className="bg-surface">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 py-20 text-center sm:py-28">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Page not found</p>
          <h1 className="mt-4 text-balance font-display text-display-lg font-medium text-fg">We couldn&apos;t find that page</h1>
          <p className="mt-4 max-w-md text-pretty text-lg leading-8 text-fg-muted">
            The link may be old or mistyped. If you were opening a report, use the latest link the lab sent you.
          </p>
          <ul className="mt-10 grid w-full gap-3 sm:grid-cols-3">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <a
                  href={href}
                  className="group flex h-full flex-col items-center gap-3 rounded-lg border border-line bg-canvas p-5 text-sm font-semibold text-fg transition-colors hover:border-line-strong"
                >
                  <Icon className="size-5 text-accent" aria-hidden="true" />
                  {label}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
            <Button href="/" trailingIcon={<ArrowRight />}>
              Go to the homepage
            </Button>
            <Button href={getCallUrl()} variant="secondary" icon={<Phone />}>
              Call {siteConfig.displayPhone}
            </Button>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
