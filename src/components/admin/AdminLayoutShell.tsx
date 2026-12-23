"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ClipboardList,
  BarChart3,
  Boxes,
  TestTube2,
  NotebookText,
  Users,
  Stethoscope,
  FlaskConical,
  ListChecks,
  UserCog,
  UserPlus,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { FeedbackProvider } from "@/components/ds";
import { NewOrderShortcut } from "@/components/admin/NewOrderShortcut";
import { ReportUpdates } from "@/components/lab/ReportUpdates";
import { useNoBrowserSuggestions } from "@/components/admin/useNoBrowserSuggestions";
import { AdminComposeEmailButton, AdminEmailProvider } from "@/components/admin/AdminEmailComposer";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { QUEUES, doneFilter, type QueueKind } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { GlobalSearch } from "@/components/lab/GlobalSearch";
import { useStaffPresence } from "./useStaffPresence";

/* ---------- Staff context ---------- */

type QueueCounts = Record<QueueKind, number>;

/**
 * Every role (staff, doctor, admin) opens and edits everything, prices and
 * doctors' cuts included, and deletes records. Admins only: Users, Activity and Security.
 */
export type StaffRole = "staff" | "doctor" | "admin";

type StaffContextValue = {
  email: string | null;
  role: StaffRole;
  isAdmin: boolean;
  /** Can change prices, doctors' cuts, payments to doctors, signatures and the rest: every role. */
  canEdit: boolean;
  counts: QueueCounts;
  /** Re-count open requests after a status change. */
  refreshCounts: () => void;
};

const StaffContext = createContext<StaffContextValue>({
  email: null,
  role: "staff",
  isAdmin: false,
  canEdit: true,
  counts: { home: 0, prescription: 0, enquiry: 0 },
  refreshCounts: () => undefined,
});

export function useStaff() {
  return useContext(StaffContext);
}

/* ---------- Navigation ---------- */

type NavItem = { href: string; label: string; icon: LucideIcon; countKey?: QueueKind; adminOnly?: boolean };

// Spec section 2: Today · Patients · Orders · Lab · Reports · Inventory · Doctors · Finance · Admin
const ALL: StaffRole[] = ["staff", "doctor", "admin"];
const NAV_GROUPS: Array<{ label: string; roles: StaffRole[]; items: NavItem[] }> = [
  {
    label: "Workspace",
    roles: ALL,
    items: [
      { href: "/admin/dashboard", label: "Home", icon: LayoutDashboard },
      { href: "/admin/lab/patients", label: "Patients", icon: Users },
    ],
  },
  {
    label: "Reports and Orders",
    roles: ALL,
    items: [
      { href: "/admin/lab/register", label: "New order", icon: UserPlus },
      { href: "/admin/reports", label: "Reports and Orders", icon: ListChecks },
      { href: "/admin/reports/upload", label: "Upload a report", icon: Upload },
      { href: "/admin/lab/collection", label: "Collection", icon: TestTube2 },
      { href: QUEUES.home.path, label: "Test bookings", icon: Home, countKey: "home" },
      { href: QUEUES.prescription.path, label: "Prescriptions", icon: ScrollText, countKey: "prescription" },
      { href: QUEUES.enquiry.path, label: "Enquiries", icon: ClipboardList, countKey: "enquiry" },
    ],
  },
  // Lab (Bench worksheets, Review and sign-off, Critical calls, Quality control) is
  // hidden from the menu for now; the pages still work at /admin/lab/worksheet,
  // /admin/lab/review, /admin/lab/critical and /admin/lab/qc.
  {
    label: "Operations",
    roles: ALL,
    items: [
      { href: "/admin/lab/insights", label: "Analytics", icon: BarChart3 },
      { href: "/admin/lab/inventory", label: "Inventory", icon: Boxes },
      { href: "/admin/lab/doctors", label: "Doctors", icon: Stethoscope },
      { href: "/admin/lab/daybook", label: "Finance", icon: NotebookText },
    ],
  },
  {
    label: "Admin",
    roles: ALL,
    items: [
      { href: "/admin/lab/master", label: "Test catalogue", icon: FlaskConical },
      { href: "/admin/users", label: "Users", icon: UserCog, adminOnly: true },
      { href: "/admin/activity", label: "Activity", icon: Activity, adminOnly: true },
      { href: "/admin/security", label: "Security", icon: ShieldCheck, adminOnly: true },
    ],
  },
];

/** Pages a role may not open (by address too, not just the menu): admin-only items (Users, Activity) and any group not open to every role. */
const RESTRICTED = NAV_GROUPS.flatMap((g) =>
  g.items.flatMap((item) => {
    const roles = item.adminOnly ? (["admin"] as StaffRole[]) : g.roles;
    return roles.length === ALL.length ? [] : [{ prefix: item.href.split("?")[0], roles }];
  }),
);
function canOpen(pathname: string, role: StaffRole) {
  const path = pathname.replace(/\/$/, "");
  const rule = RESTRICTED.find((r) => path === r.prefix || path.startsWith(`${r.prefix}/`));
  return !rule || rule.roles.includes(role);
}

/** Pages that open without signing in: the login page and the invite / set-password page. */
const PUBLIC_PATHS = new Set(["/admin/login", "/admin/accept-invite"]);

function isActiveLink(href: string, pathname: string | null) {
  if (!pathname) return false;
  const path = pathname.replace(/\/$/, "");
  // Reports and Orders opens on its list and also covers the day-by-day orders list, an open order and its Send page.
  if (href === "/admin/reports") return path === href || path === "/admin/lab" || path.startsWith("/admin/lab/visit") || path.startsWith("/admin/lab/send");
  return path === href || path.startsWith(`${href}/`);
}

function formatBusinessDate() {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

export default function AdminLayoutShell({ children }: { children: React.ReactNode }) {
  // Staff forms: no saved names, emails or addresses from the browser.
  const [shellEl, setShellEl] = useState<HTMLDivElement | null>(null);
  useNoBrowserSuggestions(shellEl);
  const router = useRouter();
  const pathname = usePathname();
  const isPreviewRoute =
    process.env.NODE_ENV === "development" && pathname?.replace(/\/$/, "") === "/admin/dashboard-preview";
  const [checking, setChecking] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [staffEmail, setStaffEmail] = useState<string | null>(null);
  const [staffRole, setStaffRole] = useState<string | null>(null);
  const [businessDate, setBusinessDate] = useState("");
  const [counts, setCounts] = useState<QueueCounts>({ home: 0, prescription: 0, enquiry: 0 });
  const [countTick, setCountTick] = useState(0);
  const publicPage = PUBLIC_PATHS.has(pathname?.replace(/\/$/, "") ?? "");
  useStaffPresence(!checking && !isPreviewRoute && !publicPage ? staffEmail : null);

  // Auth: only active staff_users may stay signed in.
  useEffect(() => {
    let mounted = true;
    if (isPreviewRoute) {
      return () => {
        mounted = false;
      };
    }

    let retry: number | undefined;
    const verifyStaff = async (userId: string, email: string | undefined) => {
      window.clearTimeout(retry);
      const { data, error, status } = await staffSupabase
        .from("staff_users")
        .select("id, role")
        .eq("user_id", userId)
        .eq("active", true)
        .maybeSingle();

      if (!mounted) return;

      // The server could not be reached or was busy. That is not a refusal, so stay signed in and ask again.
      if (error && (!status || status === 429 || status >= 500)) {
        retry = window.setTimeout(() => void verifyStaff(userId, email), 3000);
        return;
      }

      if (!data) {
        await staffSupabase.auth.signOut({ scope: "local" });
        router.replace("/admin/login/");
        setChecking(false);
        return;
      }

      setStaffEmail(email ?? null);
      setStaffRole((data as { role?: string }).role ?? null);
      setChecking(false);
    };

    const {
      data: { subscription },
    } = staffSupabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED")) {
        void verifyStaff(session.user.id, session.user.email);
      } else if (event === "INITIAL_SESSION" && !session) {
        setChecking(false);
        const currentPath = window.location.pathname.replace(/\/$/, "");
        if (!PUBLIC_PATHS.has(currentPath)) router.replace("/admin/login/");
      } else if (event === "SIGNED_OUT") {
        setStaffEmail(null);
        setStaffRole(null);
        setChecking(false);
        router.replace("/admin/login/");
      }
    });

    return () => {
      mounted = false;
      window.clearTimeout(retry);
      subscription.unsubscribe();
    };
  }, [isPreviewRoute, router]);

  useEffect(() => {
    const refresh = () => setBusinessDate(formatBusinessDate());
    const t = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  // Every link to a staff page (the menu, "← Reports and Orders", links in lists) opens it as a fresh page
  // load, like pressing refresh. Moving between pages in place sometimes kept the previous patient's order
  // on screen. Ctrl/Cmd-click, middle-click and new-tab links still work as usual.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith("/admin/")) return;
      if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      window.location.assign(url.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Open work per queue: everything not completed, cancelled or closed.
  useEffect(() => {
    if (!staffEmail || isPreviewRoute) return;
    let active = true;

    const load = async () => {
      const kinds: QueueKind[] = ["home", "prescription", "enquiry"];
      const results = await Promise.all(
        kinds.map((k) =>
          staffSupabase.from(QUEUES[k].table).select("id", { count: "exact", head: true }).not("status", "in", doneFilter(k)),
        ),
      );
      if (!active || results.some((r) => r.error)) return;
      setCounts({ home: results[0].count ?? 0, prescription: results[1].count ?? 0, enquiry: results[2].count ?? 0 });
    };

    void load();
    const interval = setInterval(() => void load(), 60_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isPreviewRoute, staffEmail, countTick]);

  // Close the mobile menu on navigation.
  useEffect(() => {
    void (async () => {
      await Promise.resolve();
      setMenuOpen(false);
    })();
  }, [pathname]);

  const refreshCounts = useCallback(() => setCountTick((n) => n + 1), []);

  const handleSignOut = async () => {
    await staffSupabase.auth.signOut({ scope: "local" });
    router.replace("/admin/login/");
  };

  const contextValue = useMemo<StaffContextValue>(
    () => ({
      email: staffEmail,
      // The role comes from staff_users (managed on the Users screen).
      role: staffRole === "admin" || staffRole === "doctor" ? staffRole : "staff",
      isAdmin: staffRole === "admin",
      canEdit: true,
      counts,
      refreshCounts,
    }),
    [staffEmail, staffRole, counts, refreshCounts],
  );

  const normalizedPath = pathname?.replace(/\/$/, "") ?? "";
  const activePath = isPreviewRoute ? "/admin/dashboard" : pathname;
  const displayEmail = isPreviewRoute ? "Local design preview" : staffEmail;
  if (PUBLIC_PATHS.has(normalizedPath)) return <FeedbackProvider>{children}</FeedbackProvider>;

  if (checking && !isPreviewRoute) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas" role="status" aria-label="Loading staff workspace">
        <div className="size-8 animate-spin rounded-full border-2 border-line border-t-accent" />
      </div>
    );
  }

  const initial = displayEmail?.trim()[0]?.toUpperCase() ?? "S";

  const navigation = (
    <nav className="flex flex-col gap-6 px-3" aria-label="Staff">
      {NAV_GROUPS.filter((group) => group.roles.includes(contextValue.role)).map((group) => (
        <div key={group.label}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{group.label}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.filter((item) => !item.adminOnly || contextValue.isAdmin).map(({ href, label, icon: Icon, countKey }) => {
              const active = isActiveLink(href, activePath);
              const count = countKey ? counts[countKey] : 0;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    title={href === "/admin/lab/register" ? "Ctrl+N from any page (Alt+N on Windows)" : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors",
                      active ? "bg-ink-950 text-fg-inverse" : "text-fg-muted hover:bg-surface-muted hover:text-fg",
                    )}
                  >
                    <Icon className={cn("size-[18px] shrink-0", active ? "text-teal-200" : "text-fg-subtle")} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {countKey && count > 0 ? (
                      <span
                        className={cn(
                          "tabular min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-semibold",
                          active ? "bg-white/15 text-fg-inverse" : "bg-teal-50 text-teal-800",
                        )}
                        aria-label={`${count} open`}
                      >
                        {count}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const account = (
    <div className="flex items-center gap-3 px-2">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink-950 text-sm font-semibold text-fg-inverse" aria-hidden="true">
        {initial}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-fg">{displayEmail?.split("@")[0] ?? "Staff"}</span>
        <span className="block truncate text-xs text-fg-subtle">{contextValue.isAdmin ? "Admin" : isPreviewRoute ? "Preview" : "Staff"}</span>
      </span>
      {isPreviewRoute ? null : (
        <button
          type="button"
          onClick={handleSignOut}
          className="grid size-9 place-items-center rounded-md text-fg-subtle transition-colors hover:bg-surface-muted hover:text-fg"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const logo = (
    <Link href="/admin/dashboard" className="block w-[132px]" aria-label="Nova Diagnostics staff workspace">
      <Image
        src="/images/nova-logo-cropped.webp"
        alt="Nova Diagnostics"
        width={800}
        height={353}
        sizes="132px"
        className="h-auto w-full object-contain mix-blend-multiply"
        priority
        unoptimized
      />
    </Link>
  );

  return (
    <StaffContext.Provider value={contextValue}>
      <FeedbackProvider>
        {isPreviewRoute ? null : <NewOrderShortcut />}
        <AdminEmailProvider>
          <div ref={setShellEl} className="staff-shell min-h-screen bg-canvas text-fg">
            <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
              <div className="shrink-0 px-6 pb-5 pt-6">
                {logo}
                <p className="mt-3 text-xs font-medium text-fg-subtle">Staff workspace</p>
              </div>
              {/* The menu scrolls on its own; the account row stays put at the bottom. */}
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">{navigation}</div>
              <div className="shrink-0 border-t border-line px-3 py-4">{account}</div>
            </aside>

            {menuOpen ? (
              <div className="fixed inset-0 z-50 lg:hidden">
                <button
                  type="button"
                  className="absolute inset-0 bg-ink-950/40 animate-fade-in"
                  aria-label="Close menu"
                  onClick={() => setMenuOpen(false)}
                />
                <aside className="absolute inset-y-0 left-0 flex w-[min(84vw,300px)] flex-col bg-surface shadow-lg animate-fade-in">
                  <div className="flex shrink-0 items-start justify-between px-5 pb-5 pt-5">
                    <div>
                      {logo}
                      <p className="mt-3 text-xs font-medium text-fg-subtle">Staff workspace</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMenuOpen(false)}
                      className="grid size-10 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg"
                      aria-label="Close menu"
                    >
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4">{navigation}</div>
                  <div className="shrink-0 border-t border-line px-3 py-4">{account}</div>
                </aside>
              </div>
            ) : null}

            <div className="min-h-screen lg:pl-64">
              <header className="sticky top-0 z-20 border-b border-line bg-surface">
                <div className="flex h-16 items-center gap-3 px-4 sm:px-6 xl:px-8">
                  <button
                    type="button"
                    onClick={() => setMenuOpen(true)}
                    className="grid size-10 shrink-0 place-items-center rounded-md border border-line text-fg hover:bg-surface-muted lg:hidden"
                    aria-label="Open menu"
                    aria-expanded={menuOpen}
                  >
                    <Menu className="size-5" aria-hidden="true" />
                  </button>

                  <GlobalSearch />

                  <div className="ml-auto flex items-center gap-3">
                    <span className="hidden whitespace-nowrap text-sm text-fg-subtle xl:inline">{businessDate} · IST</span>
                    {isPreviewRoute ? null : <AdminComposeEmailButton />}
                  </div>
                </div>
              </header>

              <main id="main" className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 xl:px-8">
                {isPreviewRoute ? null : <ReportUpdates />}
                {isPreviewRoute || canOpen(pathname ?? "", contextValue.role) ? (
                  children
                ) : (
                  <div className="mx-auto max-w-md rounded-lg border border-line bg-surface p-6 text-center">
                    <h1 className="text-lg font-semibold text-fg">You don&apos;t have access to this page</h1>
                    <p className="mt-1 text-sm text-fg-subtle">Ask an admin if you need it.</p>
                    <Link href="/admin/dashboard/" className="mt-4 inline-block text-sm font-medium text-fg underline underline-offset-2">
                      Go to Home
                    </Link>
                  </div>
                )}
              </main>
            </div>
          </div>
        </AdminEmailProvider>
      </FeedbackProvider>
    </StaffContext.Provider>
  );
}
