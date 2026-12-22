import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  LayoutDashboard,
  HeartPulse,
  ContactRound,
  BriefcaseBusiness,
  Settings2,
  Menu,
  X,
  LogOut,
  Search,
  CheckSquare,
  CalendarDays,
  Megaphone,
  Inbox,
  ChartColumn,
  CalendarClock,
  Users,
  Stethoscope,
  ClipboardList,
  FlaskConical,
  FileText,
  Shield,
  Building2,
  Phone,
  Receipt,
  Wallet,
  Package,
  ClipboardPlus,
  MessagesSquare,
  type LucideIcon,
} from "lucide-react";
import { feeds, industryModules, modules, day, label } from "./model";
import { company, nova } from "./tenant";
import { operationGroups } from "./operations";
import type { Staff } from "./Workspace";
import Brand from "./Brand";

export const groups = [
  {
    title: "Workspace",
    icon: LayoutDashboard,
    keys: [
      "Overview",
      ...(nova ? ["Customer requests"] : []),
      "tasks",
      ...(nova ? ["Patient campaigns"] : []),
      "Calendar",
      "events",
      "Analytics",
    ],
  },
  {
    title: company,
    icon: HeartPulse,
    keys: [...Object.keys(feeds), ...Object.keys(industryModules)],
  },
  {
    title: "Relationships",
    icon: ContactRound,
    keys: [
      "leads",
      "contacts",
      "companies",
      "deals",
      "calls",
      "consents",
      "campaigns",
      "support",
    ],
  },
  {
    title: "Operations",
    icon: BriefcaseBusiness,
    keys: [
      "products",
      "quotes",
      "invoices",
      "payments",
      "documents",
      "projects",
      "subscriptions",
      "team",
      "branches",
    ],
  },
  { title: "Configuration", icon: Settings2, keys: ["rules", "fields"] },
];
const icons: Record<string, LucideIcon> = {
  "Customer requests": Inbox,
  tasks: CheckSquare,
  "Patient campaigns": Megaphone,
  Calendar: CalendarDays,
  events: CalendarClock,
  Analytics: ChartColumn,
  patients: Users,
  doctors: Stethoscope,
  home: CalendarDays,
  enquiry: MessagesSquare,
  prescription: FileText,
  visits: ClipboardList,
  bills: Receipt,
  receipts: Wallet,
  catalogue: Package,
  centres: Building2,
  staff: Shield,
  companies: Building2,
  calls: Phone,
  campaigns: Megaphone,
  products: Package,
  invoices: Receipt,
  payments: Wallet,
  team: Users,
  documents: FileText,
  "lab/register": ClipboardPlus,
  "lab/patients": Users,
  reports: FileText,
  "home-collections": CalendarDays,
  enquiries: MessagesSquare,
  "lab/doctors": Stethoscope,
  users: Shield,
};
export default function StaffShell({
  user,
  logout,
  current,
  go,
  search,
  actions,
  children,
}: {
  user: Staff;
  logout: () => void;
  current: string;
  go?: (key: string) => void;
  search: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  const admin = user.role === "admin";
  const [filter, setFilter] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [mobile, setMobile] = useState(
    () => window.matchMedia("(max-width: 1023px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const change = () => setMobile(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  function reveal() {
    const el = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (el && nav.current) {
      const box = el.getBoundingClientRect(),
        area = nav.current.getBoundingClientRect();
      if (box.top < area.top || box.bottom > area.bottom)
        nav.current.scrollTop += box.top - area.top - area.height / 2;
    }
  }
  useEffect(reveal, [current, mobile, filter]);
  function select(key: string) {
    drawer.current?.close();
    setFilter("");
    go?.(key);
  }
  const sections = groups.map(({ title, icon, keys }) => ({
    title,
    icon,
    items: keys
      .filter((k) => admin || (!modules[k]?.admin && k !== "staff"))
      .map((key) => ({
        key,
        title: label(key),
        href: "/#" + encodeURIComponent(key),
      })),
  }));
  if (nova) {
    const { orders, laboratory, administration } = operationGroups(admin);
    const workflows = (entries: string[][]) =>
      entries.map(([title, key]) => ({
        key,
        title: key === "enquiries" ? "Manage enquiries" : title,
        href: "/admin/" + key + "/",
      }));
    sections.splice(
      1,
      0,
      {
        title: "Orders & reports",
        icon: ClipboardList,
        items: [
          { key: "admin", title: "Nova operations", href: "/admin/" },
          ...workflows(orders),
        ],
      },
      {
        title: "Laboratory",
        icon: FlaskConical,
        items: workflows(laboratory),
      },
      {
        title: "Administration",
        icon: Shield,
        items: workflows(administration),
      },
    );
  }
  const term = filter.trim().toLowerCase();
  const matched = sections
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        (group.title + " " + item.title).toLowerCase().includes(term),
      ),
    }))
    .filter((group) => group.items.length);
  const menu = (
    <>
      <div className="railBrand">
        <Brand />
        {mobile && (
          <button
            aria-label="Close menu"
            onClick={() => drawer.current?.close()}
          >
            <X size={20} />
          </button>
        )}
      </div>
      <label className="railFilter">
        <Search size={16} />
        <input
          type="search"
          aria-label="Filter menu"
          placeholder="Filter menu"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            if (nav.current) nav.current.scrollTop = 0;
          }}
        />
      </label>
      <nav aria-label="Staff menu" ref={nav}>
        {!matched.length && <p>No matching items</p>}
        {matched.map(({ title, icon, items }) => (
          <div key={title}>
            <div className="railGroup">{title}</div>
            {items.map(({ key, title, href }) => {
              const Icon = icons[key] || icon;
              const content = (
                <>
                  <Icon size={18} />
                  {title}
                </>
              );
              const active = (
                href.startsWith("/#")
                  ? current === key
                  : current === href.slice(0, -1)
              )
                ? "page"
                : undefined;
              return go && href.startsWith("/#") ? (
                <button
                  key={key}
                  aria-current={active}
                  onClick={() => select(key)}
                >
                  {content}
                </button>
              ) : (
                <a
                  key={key}
                  aria-current={active}
                  href={href}
                  onClick={() => drawer.current?.close()}
                >
                  {content}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="railAccount">
        <span>{(user.name || user.email).slice(0, 1).toUpperCase()}</span>
        <div>
          {user.name || user.email}
          <div>{user.role}</div>
        </div>
        <button title="Sign out" aria-label="Sign out" onClick={logout}>
          <LogOut size={18} />
        </button>
      </div>
    </>
  );
  return (
    <div className="staffFrame">
      {mobile ? (
        <dialog
          className="staffRail"
          aria-label="Navigation"
          ref={drawer}
          onClose={() => setFilter("")}
          onClick={(e) => {
            if (
              e.target === e.currentTarget &&
              e.clientX >= e.currentTarget.getBoundingClientRect().right
            )
              drawer.current?.close();
          }}
        >
          {menu}
        </dialog>
      ) : (
        <aside className="staffRail">{menu}</aside>
      )}
      <header className="staffBar">
        {mobile && (
          <button
            aria-label="Open menu"
            onClick={() => {
              drawer.current?.showModal();
              reveal();
            }}
          >
            <Menu size={21} />
          </button>
        )}
        <div className="staffSearch">{search}</div>
        <time>
          {new Date(day() + "T12:00:00").toLocaleDateString("en-IN", {
            weekday: "short",
            day: "numeric",
            month: "short",
            year: "numeric",
          })}
        </time>
        {actions}
      </header>
      {children}
    </div>
  );
}
