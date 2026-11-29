"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { CalendarCheck, CalendarClock, FileText, LineChart, LogOut, ShieldCheck, UserRound, Users } from "lucide-react";
import { Button, Skeleton, useFeedback } from "@/components/ds";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { displayName } from "@/lib/names";
import { cn } from "@/lib/utils";
import type { PatientUser } from "./usePatientSession";

const NAV = [
  { href: "/patient/dashboard/", label: "Reports", icon: FileText },
  { href: "/patient/trends/", label: "Trends", icon: LineChart },
  { href: "/patient/bookings/", label: "Bookings", icon: CalendarClock },
  { href: "/patient/family/", label: "Family", icon: Users },
  { href: "/patient/profile/", label: "Profile and security", icon: UserRound },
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
    <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-[15rem_1fr] lg:gap-10">
      <aside className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-8 lg:self-start">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-fg-inverse" aria-hidden="true">
            {user ? initials(user.name, user.email) : ""}
          </span>
          <div className="min-w-0">
            {user ? (
              <>
                <p className="truncate font-semibold text-fg">{user.name ? displayName(user.name) : "Your account"}</p>
                <p className="truncate text-sm text-fg-subtle">{user.email}</p>
              </>
            ) : (
              <>
                <Skeleton className="h-4 w-28" />
                <Skeleton className="mt-1.5 h-3 w-36" />
              </>
            )}
          </div>
        </div>

        <nav aria-label="Account" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:overflow-visible lg:px-0">
          <ul className="flex gap-1 lg:flex-col">
            {NAV.map(({ href, label, icon: Icon }) => (
              <li key={href} className="shrink-0">
                <Link
                  href={href}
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
          <p className="mt-1 text-sm text-fg-subtle">Home collection in Vashi and nearby.</p>
          <Button href="/book/" size="sm" className="mt-3" block icon={<CalendarCheck />}>
            Book a test
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-display-lg font-medium text-fg">{title}</h1>
            {description ? <p className="mt-2 text-[0.9375rem] text-fg-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
        </div>
        {children}
      </div>
    </div>
  );
}
