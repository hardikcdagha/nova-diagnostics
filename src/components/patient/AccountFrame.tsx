"use client";



import Link from "next/link";
import { useVisit } from "@/components/VisitSelection";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { CalendarCheck, CalendarClock, LayoutGrid, MapPin, ChevronDown, FileText, LineChart, LogOut, ShieldCheck, UserRound, Users } from "lucide-react";
import { Button, Skeleton, useFeedback } from "@/components/ds";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { displayName } from "@/lib/names";
import { cn } from "@/lib/utils";
import type { PatientUser } from "./usePatientSession";

const NAV = [
  { href: "/patient/account/", label: "My account", icon: LayoutGrid },
  { href: "/patient/profile/", label: "Edit profile & security", icon: UserRound },
  { href: "/patient/dashboard/", label: "Reports", icon: FileText },
  { href: "/patient/trends/", label: "Trends", icon: LineChart },
  { href: "/patient/bookings/", label: "Bookings", icon: CalendarClock },
  { href: "/patient/family/", label: "Family", icon: Users },
  { href: "/patient/addresses/", label: "Saved addresses", icon: MapPin },
  { href: "/patient/privacy/", label: "Privacy and data", icon: ShieldCheck },
];

function initials(name: string, email: string) {
  const source = displayName(name) !== "—" ? displayName(name) : email.split("@")[0];
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "N";
}

/** Signed-in patient frame: account card, section navigation and page heading. */
export function AccountFrame({
  user,
  title,
  description,
  actions,
  children,
}: {
  user: PatientUser | null;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const cart=useVisit();
  const [expanded, setExpanded] = useState(false);
  const pathname = usePathname() ?? "";
  const { confirm } = useFeedback();

  const here = (href: string) => {
    const path = pathname.replace(/\/$/, "");
    const target = href.replace(/\/$/, "");
    return path === target || (target === "/patient/dashboard" && path === "/patient/results");
  };

  const signOut = async () => {
    const ok = await confirm({ title: "Sign out?", description: "You can sign back in any time with your email.", confirmLabel: "Sign out" });
    if (!ok) return;

    await supabase.auth.signOut({ scope: "local" });
  };

  return (
    <div className="nova-account">
      <div className="nova-account-nav">
        <div className="nova-identity flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-fg-inverse" aria-hidden="true">
            {user ? initials(user.name, user.email) : ""}
          </span>
          <div className="min-w-0">
            {user ? (
              <>
                <p className="wrap-anywhere font-semibold text-fg">{user.name ? displayName(user.name) : "Your account"}</p>
                <p className="wrap-anywhere text-sm text-fg-subtle">{user.email}</p><Link href="/patient/profile/" className="text-sm text-accent underline">Edit profile</Link>
              </>
            ) : (
              <>
                <Skeleton className="h-4 w-28 max-w-full" />
                <Skeleton className="mt-1.5 h-3 w-36 max-w-full" />
              </>
            )}
          </div>
          <button type="button" className="nova-account-toggle" aria-expanded={expanded} aria-controls="account-links"
            onClick={() => setExpanded(!expanded)}>
            Account <ChevronDown size={16} aria-hidden />
          </button>
        </div>

        <nav aria-label="Account" id="account-links" data-expanded={expanded}>
          <ul className="flex flex-col gap-1">
            {NAV.map(({ href, label, icon: Icon }) => (
              <li key={href} className="shrink-0">
                <Link
                  href={href}
                  onClick={() => setExpanded(false)}
                  aria-current={here(href) ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 items-center gap-2.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors",
                    here(href) ? "bg-surface text-fg shadow-xs ring-1 ring-line" : "text-fg-muted hover:bg-surface-muted hover:text-fg",
                  )}
                >
                  <Icon className={cn("size-4", here(href) ? "text-accent" : "text-fg-subtle")} aria-hidden="true" />
                  {label}
                </Link>
              </li>
            ))}
            <li className="shrink-0 lg:mt-2 lg:border-t lg:border-line lg:pt-2">
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex min-h-10 w-full items-center gap-2.5 whitespace-nowrap rounded-md px-3 text-sm font-medium text-fg-muted hover:bg-surface-muted hover:text-fg"
              >
                <LogOut className="size-4 text-fg-subtle" aria-hidden="true" />
                Sign out
              </button>
            </li>
          </ul>
        </nav>

        <div className="hidden rounded-lg border border-line bg-surface p-4 lg:block">
          <p className="text-sm font-semibold text-fg">Need a test?</p>
          <p className="mt-1 text-sm text-fg-subtle">See prices and choose a lab visit or free home collection.</p>
          <Button href="/book/" size="sm" className="mt-3" block icon={<CalendarCheck />}>
            Book a test
          </Button>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <div className="nova-account-heading">
          <div>
            <h1 className="font-display text-display-lg font-medium text-fg">{title}</h1>
            {description ? <p className="mt-2 text-[0.9375rem] text-fg-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        {cart.selected.length>0&&cart.draft&&<Link href="/book/" className="mb-3 flex min-h-11 items-center gap-2 font-semibold text-accent">Return to checkout · {cart.selected.length} {cart.selected.length===1?"test":"tests"}</Link>}
         {children}
      </div>
    </div>
  );
}
