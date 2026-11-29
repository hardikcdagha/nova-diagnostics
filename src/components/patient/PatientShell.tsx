import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Phone } from "lucide-react";
import { siteConfig } from "@/config/site";

/**
 * Calm, minimal frame for patient-facing screens: sign-in, report lists,
 * report links and lookups. No marketing navigation, help always one tap away.
 */
export function PatientShell({ children, label = "Patient portal" }: { children: React.ReactNode; label?: string }) {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/90">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-4">
            <Link href="/" aria-label="Nova Diagnostics home" className="shrink-0">
              <Image
                src="/images/nova-logo-cropped.webp"
                alt="Nova Diagnostics"
                width={800}
                height={353}
                sizes="120px"
                className="h-auto w-[104px] mix-blend-multiply sm:w-[120px]"
                priority
                unoptimized
              />
            </Link>
            <span className="hidden h-6 border-l border-line sm:block" aria-hidden="true" />
            <span className="hidden text-sm font-medium text-fg-muted sm:block">{label}</span>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <a
              href={`tel:${siteConfig.phone}`}
              className="inline-flex min-h-10 items-center gap-2 rounded-md px-2.5 text-sm font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
              aria-label={`Call Nova Diagnostics on ${siteConfig.displayPhone}`}
            >
              <Phone className="size-4 text-accent" aria-hidden="true" />
              <span className="hidden sm:inline">{siteConfig.displayPhone}</span>
            </a>
            <Link
              href="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
            >
              <span className="hidden sm:inline">Website</span>
              <ArrowUpRight className="size-4" aria-hidden="true" />
              <span className="sr-only sm:hidden">Nova Diagnostics website</span>
            </Link>
          </div>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-5 text-xs text-fg-subtle sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>Nova Diagnostics, Sector 14, Vashi, Navi Mumbai</p>
          <p className="flex gap-4">
            <Link href="/privacy-policy" className="hover:text-fg">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-fg">
              Terms
            </Link>
          </p>
        </div>
      </footer>
    </div>
  );
}

/** "Need help?" strip with WhatsApp and call, used under report cards. */
export function PatientHelp({ message = "Hello Nova Diagnostics, I need help with my report." }: { message?: string }) {
  const wa = `https://wa.me/${siteConfig.whatsappNumber}?text=${encodeURIComponent(message)}`;
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-fg-subtle">Need help? The lab team can share your report directly.</p>
      <div className="flex flex-wrap justify-center gap-2">
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg shadow-xs hover:bg-surface-muted"
        >
          WhatsApp the lab
        </a>
        <a
          href={`tel:${siteConfig.phone}`}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-4 text-sm font-semibold text-fg shadow-xs hover:bg-surface-muted"
        >
          Call {siteConfig.displayPhone}
        </a>
      </div>
    </div>
  );
}
