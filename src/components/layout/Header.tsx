"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, FileText, Menu, MessageCircle, Phone, X } from "lucide-react";
import { Button } from "@/components/ds";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { siteConfig } from "@/config/site";
import { cn, getCallUrl, getWhatsappUrl } from "@/lib/utils";

const navigation = [
  { label: "Tests", href: "/tests" },
  { label: "Health packages", href: "/packages" },
  { label: "Home collection", href: "/home-sample-collection" },
  { label: "Upload prescription", href: "/upload-prescription" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  // Patient session only changes the label of the reports link. Read the
  // patient portal's saved sign-in directly, so public pages don't need to
  // download the Supabase client just for this.
  useEffect(() => {
    const check = () => {
      try {
        const raw = window.localStorage.getItem("nova-patient-auth");
        const saved = raw ? (JSON.parse(raw) as { refresh_token?: string } | null) : null;
        setIsLoggedIn(Boolean(saved?.refresh_token));
      } catch {
        setIsLoggedIn(false);
      }
    };
    void Promise.resolve().then(check);
    window.addEventListener("storage", check);
    return () => window.removeEventListener("storage", check);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile menu on navigation and with Escape; lock page scroll while open.
  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      setOpen(false);
    })();
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const reportsHref = isLoggedIn ? "/patient/dashboard" : "/patient/login";
  const reportsLabel = isLoggedIn ? "My reports" : "Get reports";

  return (
    <header
      className={cn(
        // Solid background on purpose: backdrop-filter would trap the fixed mobile menu inside the header.
        "sticky top-0 z-50 border-b bg-surface transition-[border-color,box-shadow] duration-200",
        scrolled || open ? "border-line shadow-xs" : "border-transparent",
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-fg-inverse"
      >
        Skip to content
      </a>

      <div className="mx-auto flex h-[4.5rem] w-full max-w-[1200px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
        <BrandLogo variant="header" />

        <nav className="hidden items-center gap-1 xl:flex" aria-label="Main">
          {navigation.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative whitespace-nowrap rounded-sm px-3 py-2 text-sm font-medium text-fg-muted transition-colors hover:text-fg",
                  active &&
                    "text-fg after:absolute after:inset-x-3 after:-bottom-[1.05rem] after:h-0.5 after:rounded-full after:bg-accent",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <a
            href={getCallUrl()}
            className="hidden items-center gap-2 whitespace-nowrap rounded-sm px-2 py-2 text-sm font-medium text-fg-muted hover:text-fg 2xl:inline-flex"
          >
            <Phone className="size-4 text-accent" aria-hidden="true" />
            {siteConfig.displayPhone}
          </a>
          <Button
            href={reportsHref}
            variant="ghost"
            size="sm"
            icon={<FileText />}
            className={cn(pathname.startsWith("/patient") && "bg-surface-muted text-fg")}
          >
            {reportsLabel}
          </Button>
          <Button href="/contact" size="sm">
            Book a test
          </Button>
        </div>

        <button
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-md border border-line text-fg hover:bg-surface-muted xl:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {open ? (
        <div
          id="mobile-menu"
          className="fixed inset-x-0 bottom-0 top-[4.5rem] z-50 overflow-y-auto overscroll-contain border-t border-line bg-surface animate-fade-in xl:hidden"
        >
          <nav className="mx-auto flex max-w-[1200px] flex-col px-4 py-4 sm:px-6" aria-label="Mobile">
            {navigation.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between border-b border-line py-4 text-lg font-medium text-fg",
                    active && "text-accent",
                  )}
                >
                  {item.label}
                  <ArrowRight className="size-4 text-fg-subtle" aria-hidden="true" />
                </Link>
              );
            })}
            <Link
              href={reportsHref}
              className="flex items-center justify-between border-b border-line py-4 text-lg font-medium text-fg"
            >
              {isLoggedIn ? "My reports" : "Get your reports"}
              <FileText className="size-4 text-fg-subtle" aria-hidden="true" />
            </Link>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <Button href="/contact" size="lg" block>
                Book a test
              </Button>
              <Button href={getWhatsappUrl()} variant="secondary" size="lg" block icon={<MessageCircle />}>
                WhatsApp us
              </Button>
              <Button href={getCallUrl()} variant="secondary" size="lg" block icon={<Phone />} className="sm:col-span-2">
                Call {siteConfig.displayPhone}
              </Button>
            </div>
            <p className="mt-6 text-sm leading-6 text-fg-subtle">{siteConfig.address}</p>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
