import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { siteConfig } from "@/config/site";
import { SiteMenu } from "./SiteMenu";
import "./public-site.css";

export function PublicFrame({ children, patientLabel }: { children: ReactNode; patientLabel?: string }) {
  return (
    <div className="nova-public">
      <a className="nova-skip" href="#main">Skip to content</a>
      <header className="nova-header">
        {/* The cinematic homepage is served separately from the app router. */}
        <a className="nova-brand" href={siteConfig.url} aria-label="Nova Diagnostics home">
          <Image src="/images/nova-logo-cropped.webp" alt="Nova Diagnostics" width={800} height={353} priority unoptimized />
        </a>
        <SiteMenu />
      </header>
      <main id="main" tabIndex={-1} data-surface={patientLabel ? "patient" : "marketing"} aria-label={patientLabel}>
        {children}
      </main>
      <footer className="nova-foot">
        <div>
          <p>Nova Diagnostics</p>
          <p>Sector 14, Vashi, Navi Mumbai</p>
          <a href={`tel:${siteConfig.phone}`}>Call {siteConfig.displayPhone}</a>
        </div>
        <nav aria-label="Visit the lab">
          <Link prefetch={false} href="/tests/">Find a test</Link>
          <Link prefetch={false} href="/packages/">Health packages</Link>
          <Link prefetch={false} href="/home-sample-collection/">Home collection</Link>
          <Link prefetch={false} href="/book/">Book a test</Link>
          <Link prefetch={false} href="/upload-prescription/">Upload prescription</Link>
        </nav>
        <nav aria-label="Patient support">
          <Link prefetch={false} href="/reports/">My reports</Link>
          <Link prefetch={false} href="/patient/login/">Sign in for past reports</Link>
          <Link prefetch={false} href="/about/">About Nova</Link>
          <Link prefetch={false} href="/contact/">Contact the lab</Link>
          <Link prefetch={false} href="/blog/">Health guides</Link>
        </nav>
        <div className="nova-legal">
          <a href={siteConfig.url}>Home</a>
          <Link prefetch={false} href="/privacy-policy/">Privacy</Link>
          <Link prefetch={false} href="/terms/">Terms</Link>
          <Link prefetch={false} href="/terms/#refunds-and-cancellations">Cancellations and refunds</Link>
        </div>
      </footer>
    </div>
  );
}
