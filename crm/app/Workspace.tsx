"use client";
import Campaigns from "./Campaigns";
import Select from "./Select";
import { useEffect, useState, useRef, type FormEvent } from "react";
import {
  Eye,
  EyeOff,
  ArrowUpRight,
  UserRound,
  X,
  Clock3,
  ArrowRight,
  Menu,
  LogOut,
  Search,
  Plus,
  Sun,
  Moon,
  RefreshCw,
  LayoutDashboard,
  CalendarDays,
  ContactRound,
  BriefcaseBusiness,
  HeartPulse,
  Settings2,
  CheckSquare,
  ChevronRight,
  Download,
} from "lucide-react";
import {
  db,
  blank,
  org,
  modules,
  feeds,
  industryModules,
  query,
  label,
  item,
  day,
  money,
  stages,
  size,
  key,
  type Item,
} from "./model";
import { company, nova } from "./tenant";
import Requests from "./Requests";
import Reminders from "./Reminders";
import Analytics from "./Analytics";
import Editor from "./Editor";
import Brand from "./Brand";
export type Staff = { id: string; email: string; name: string; role: string };
export default function Workspace({
  Content,
}: {
  Content?: React.ComponentType<{ user: Staff; logout: () => Promise<void> }>;
} = {}) {
  const [user, set] = useState<Staff>(),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  const generation = useRef(0);
  const [reveal, show] = useState(false);
  async function verify() {
    const n = ++generation.current;
    const {
      data: { user },
    } = await db.auth.getUser();
    if (n !== generation.current) return;
    if (user) {
      const { data, error } = nova
        ? await db
            .from("staff_users")
            .select("full_name,role")
            .eq("user_id", user.id)
            .eq("active", true)
            .maybeSingle()
        : await db
            .from("crm_members")
            .select("manager")
            .eq("workspace", org)
            .eq("user_id", user.id)
            .maybeSingle();
      if (n !== generation.current) return;
      if (data) {
        set({
          id: user.id,
          email: user.email || "",
          name: ("full_name" in data && data.full_name) || user.email,
          role: "role" in data ? data.role : data.manager ? "admin" : "staff",
        });
        fail("");
        wait(false);
        return;
      }
      fail(
        error
          ? "Could not verify access. Try again."
          : nova
            ? "An active Nova staff account is required."
            : "Workspace membership required.",
      );
      await db.auth.signOut({ scope: "local" });
    }
    set(undefined);
    wait(false);
  }
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (!session) {
        generation.current++;
        set(undefined);
        wait(false);
      } else if (event !== "TOKEN_REFRESHED") {
        set((current) =>
          current?.id === session.user.id ? current : undefined,
        );
        setTimeout(verify, 0);
      }
    });
    const timer = setInterval(verify, 60000);
    return () => {
      clearInterval(timer);
      data.subscription.unsubscribe();
    };
  }, []);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    wait(true);
    fail("");
    const { error } = await db.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    if (error) {
      fail("Sign-in failed. Check your credentials and connection.");
      wait(false);
    }
  }
  async function logout() {
    generation.current++;
    set(undefined);
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) fail("Sign-out failed. Reconnect and try again.");
  }
  if (user)
    return Content ? (
      <Content user={user} logout={logout} />
    ) : (
      <Desk key={user.id} user={user} logout={logout} />
    );
  return (
    <div className="novaCRM">
      <header className="nova-header">
        <Brand />
        {nova && (
          <nav className="topPill">
            <a href="/portal/">
              <UserRound size={18} />
              Patient support
            </a>
            <a className="siteLink" href="https://www.novadiagnosticslab.com/">
              Visit website <ArrowUpRight size={17} />
            </a>
          </nav>
        )}
      </header>
      <main className="crmLogin">
        <form onSubmit={login}>
          <small className="crumb">
            Nova CRM <ChevronRight size={14} />
            <span>Staff access</span>
          </small>
          <h1>Sign in to CRM</h1>
          <p>Use your {company} staff credentials.</p>
          <label>
            Work email
            <input
              required
              autoComplete="username"
              type="email"
              name="email"
              placeholder="you@example.com"
            />
          </label>
          <label htmlFor="crm-password">Password</label>
          <div className="secret">
            <input
              id="crm-password"
              required
              autoComplete="current-password"
              type={reveal ? "text" : "password"}
              name="password"
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => show(!reveal)}
              aria-label={reveal ? "Hide password" : "Show password"}
            >
              {reveal ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Checking access…" : "Sign in"}
            <ArrowRight size={19} />
          </button>
        </form>
        {nova && (
          <figure className="labScene" aria-label="Nova Diagnostics laboratory">
            <figcaption>
              <span>Nova Diagnostics</span>Vashi, Navi Mumbai
            </figcaption>
          </figure>
        )}
      </main>
    </div>
  );
}
const groups = [
  {
    title: "Workspace",
    icon: LayoutDashboard,
    keys: [
      "Overview",
      ...(nova ? ["Customer requests"] : []),
      "tasks",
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
      ...(nova ? ["Patient campaigns"] : []),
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
function Desk({ user, logout }: { user: Staff; logout: () => void }) {
  const [view, setView] = useState("Overview"),
    [open, menu] = useState(false),
    [dark, theme] = useState(true),
    [version, refresh] = useState(0),
    [editing, edit] = useState<Item>(),
    [search, find] = useState("");
  const admin = user.role === "admin";
  const tabs = nova
    ? [
        "Overview",
        "enquiry",
        "home",
        "patients",
        "tasks",
        "Patient campaigns",
        "Calendar",
        "deals",
        "Analytics",
      ]
    : [
        "Overview",
        "leads",
        "contacts",
        "tasks",
        "Calendar",
        "deals",
        "Analytics",
      ];
  const directory = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) directory.current?.showModal();
    else directory.current?.close();
  }, [open]);
  useEffect(() => {
    const read = () => {
      const v = location.hash.slice(1).replaceAll("%20", " ");
      if (
        groups.some((g) => g.keys.includes(v)) &&
        (admin || (!modules[v]?.admin && v !== "staff"))
      )
        setView(v);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [admin]);

  function go(k: string) {
    menu(false);
    history.replaceState(null, "", "#" + encodeURIComponent(k));
    setView(k);
    find("");
    edit(undefined);
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        if (!editing) document.getElementById("crm-search")?.focus();
      }
      if (e.key === "Escape") {
        menu(false);
        edit(undefined);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [editing]);
  const current = search.trim() ? "Search" : view;
  const add = modules[current] ? current : "tasks";
  return (
    <div className={"novaCRM crmDesk" + (dark ? "" : " light")}>
      <dialog
        className="directory"
        ref={directory}
        onCancel={() => menu(false)}
        aria-label="CRM directory"
      >
        <div className="row">
          <h2>Menu</h2>
          <button aria-label="Close menu" onClick={() => menu(false)}>
            <X size={20} />
          </button>
        </div>
        <nav>
          {groups.map(({ title, icon: Icon, keys }) => {
            const visible = keys.filter(
              (k) => admin || (!modules[k]?.admin && k !== "staff"),
            );
            return (
              visible.length > 0 && (
                <div key={title}>
                  <small>
                    <Icon size={15} />
                    {title}
                  </small>
                  {visible.map((k) => (
                    <button
                      key={k}
                      aria-current={view === k ? "page" : undefined}
                      onClick={() => go(k)}
                    >
                      {label(k)}
                      {view === k && <ChevronRight size={14} />}
                    </button>
                  ))}
                </div>
              )
            );
          })}
        </nav>
        <p>
          {user.name} · {user.role}
        </p>
        <button onClick={logout} title="Sign out">
          <LogOut size={17} />
          Sign out
        </button>
      </dialog>
      <header className="nova-header">
        <Brand />
        <div className="topPill">
          {nova && (
            <a href="/admin/" className="operationsLink">
              <HeartPulse size={18} />
              Nova operations
            </a>
          )}
          <Reminders edit={edit} version={version} />
          <button aria-label="Refresh" onClick={() => refresh((v) => v + 1)}>
            <RefreshCw size={17} />
          </button>
          <button aria-label="Toggle theme" onClick={() => theme(!dark)}>
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button aria-label="Open menu" onClick={() => menu(true)}>
            Menu <Menu size={19} />
          </button>
        </div>
      </header>
      <main>
        <article>
          <div className="row titleRow">
            <div>
              <small className="crumb">
                Nova CRM <ChevronRight size={14} />
                <span>
                  {new Date(day() + "T12:00:00").toLocaleDateString("en-IN", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </small>
              <h1>{label(current)}</h1>
            </div>
            {current === "Patient campaigns" ? (
              admin && (
                <button
                  className="primary"
                  onClick={() =>
                    document
                      .getElementById("compose-campaign")
                      ?.scrollIntoView()
                  }
                >
                  <Plus size={17} />
                  New campaign
                </button>
              )
            ) : (
              <button
                className="primary"
                onClick={() => edit(blank(add, user.name))}
              >
                <Plus size={17} />
                {add === "tasks" ? "New task" : "Add record"}
              </button>
            )}
          </div>
          <label className="search">
            <Search size={20} />
            <input
              aria-label="Global search"
              id="crm-search"
              type="search"
              placeholder="Search across CRM"
              value={search}
              onChange={(e) => find(e.target.value)}
            />
            <kbd>⌘ K</kbd>
          </label>
          <nav className="tabs" aria-label="Quick views">
            {(!tabs.includes(current) && current !== "Search"
              ? [current, ...tabs]
              : tabs
            ).map((k) => (
              <button
                key={k}
                aria-current={current === k ? "page" : undefined}
                onClick={() => go(k)}
              >
                {label(k)}
              </button>
            ))}
          </nav>
          {current === "Patient campaigns" && nova ? (
            <Campaigns key={String(admin)} admin={admin} />
          ) : current === "Customer requests" ? (
            <Requests key={version} client={db} staff />
          ) : (
            <Board
              key={current + version}
              owner={user.name}
              view={current}
              go={go}
              edit={edit}
              search={search}
              admin={admin}
            />
          )}
        </article>
      </main>
      {editing && (
        <Editor
          key={key(editing)}
          initial={editing}
          edit={edit}
          saved={() => {
            edit(undefined);
            refresh((v) => v + 1);
          }}
          user={user.name}
        />
      )}
    </div>
  );
}
function exportPage(rows: Item[]) {
  const csv = [
    ["Module", "Name", "Status", "Owner", "Due", "Amount"],
    ...rows.map((r) => [
      label(r.kind),
      r.title,
      r.stage,
      r.owner_name,
      r.due,
      r.amount,
    ]),
  ]
    .map((row) =>
      row
        .map(
          (x) =>
            '"' +
            String(x ?? "")
              .replace(/^\s*[=+@-]/, "'$&")
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "CRM-" + day() + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function Board({
  owner,
  view,
  search,
  go,
  edit,
  admin,
}: {
  owner: string;
  view: string;
  search: string;
  go: (s: string) => void;
  edit: (r: Item) => void;
  admin: boolean;
}) {
  const [rows, set] = useState<Item[]>([]),
    [counts, stats] = useState<Record<string, number>>({}),
    [error, fail] = useState(""),
    [loading, wait] = useState(true),
    [page, paginate] = useState(0),
    [scope, refine] = useState("all"),
    [term, filter] = useState(""),
    [stage, select] = useState(""),
    [archived, archive] = useState(false),
    [date, choose] = useState(day());
  const overview = view === "Overview",
    analytics = view === "Analytics",
    calendar = view === "Calendar",
    global = view === "Search";
  const single = !overview && !analytics && !calendar && !global;
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(
      async () => {
        wait(true);
        fail("");
        const keys = global
          ? [...Object.keys(modules), ...Object.keys(feeds)].filter(
              (k) => admin || (!modules[k]?.admin && k !== "staff"),
            )
          : calendar
            ? ["events", "tasks", "home"]
            : overview
              ? ["tasks", "enquiry", "home", "leads", "deals"]
              : analytics
                ? [
                    "leads",
                    "deals",
                    "visits",
                    "patients",
                    "doctors",
                    "bills",
                    "receipts",
                    "support",
                  ]
                : [view];
        const results = await Promise.all(
          keys
            .filter((k) => modules[k] || feeds[k])
            .map(async (k) => {
              let q = query(
                k,
                search || term,
                page,
                stage,
                archived,
                overview && k === "tasks",
              );
              if (single && modules[k]) {
                if (scope === "mine") q = q.eq("owner_name", owner);
                if (scope === "overdue")
                  q = q
                    .lt("due", day())
                    .not(
                      "stage",
                      "in",
                      '("Paid","Converted","Inactive","Completed","Resolved","Lost","Won","Void","Cancelled","Declined","Expired","Superseded","Refunded","Received","Logged")',
                    );
                if (scope === "today") q = q.eq("due", day());
                if (scope === "stale")
                  q = q.lt(
                    "updated_at",
                    new Date(Date.now() - 7 * 86400000).toISOString(),
                  );
              }
              if (calendar)
                q =
                  k === "home"
                    ? q.or(
                        "confirmed_date.eq." +
                          date +
                          ",and(confirmed_date.is.null,preferred_date.eq." +
                          date +
                          ")",
                      )
                    : q.eq("due", date);
              if (overview && k === "tasks") q = q.neq("stage", "Completed");
              if (overview && k === "enquiry")
                q = q.in("status", ["New", "Viewed", "Contacted"]);
              if (overview && k === "home")
                q = q.not(
                  "status",
                  "in",
                  '("Completed","Cancelled","No Response")',
                );
              if (overview && k === "deals")
                q = q.not("stage", "in", '("Won","Lost")');
              if (overview && k === "leads")
                q = q.in("stage", ["New", "Contacted", "Qualified"]);
              if ((overview && k !== "tasks") || analytics)
                q = q.range(
                  0,
                  overview && ["home", "enquiry"].includes(k) ? 3 : 0,
                );
              if (global) q = q.range(0, 4);
              const { data, error, count } = await q;
              return {
                k,
                error,
                count: count || 0,
                rows: (data || []).map((r) =>
                  item(k, r as unknown as Record<string, string>),
                ),
              };
            }),
        );
        if (stale) return;
        const failed = results.filter((r) => r.error);
        if (failed.length)
          fail(
            "Unable to load " +
              failed.map((r) => label(r.k)).join(", ") +
              ". Check access and refresh.",
          );
        set(results.flatMap((r) => r.rows));
        stats(Object.fromEntries(results.map((r) => [r.k, r.count])));
        wait(false);
      },
      search || term ? 350 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [
    owner,
    scope,
    single,
    view,
    search,
    term,
    stage,
    page,
    archived,
    calendar,
    date,
    global,
    overview,
    analytics,
    admin,
  ]);
  const by = (k: string) => rows.filter((r) => r.kind === k);
  async function move(id: string, stage: string) {
    const record = rows.find((r) => r.id === id && r.kind === "deals");
    if (!record || record.stage === stage || archived) return;
    const { data, error } = await db
      .from("crm_records")
      .update({ stage })
      .eq("workspace", org)
      .eq("id", id)
      .eq("updated_at", record.updated_at)
      .select("*")
      .maybeSingle();
    if (error || !data)
      fail("Move failed. Refresh the pipeline and try again.");
    else set((previous) => previous.map((r) => (r.id === id ? data : r)));
  }
  const pages = Math.ceil(Math.max(0, ...Object.values(counts)) / size);
  const list = (items: Item[]) => (
    <div className="panel">
      {items.length === 0 ? (
        <p className="empty">No records here yet.</p>
      ) : (
        items.map((r) => (
          <button
            draggable={view === "deals" && !archived}
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-crm-deal", r.id)
            }
            className="entry"
            key={key(r)}
            onClick={() => edit(r)}
          >
            <span>
              <strong>{r.title}</strong>
              <em>
                {[
                  label(r.kind),
                  r.owner_name ||
                    r.details.mobile ||
                    r.details.Email ||
                    r.details.clinic ||
                    r.details.doctor_name ||
                    r.details.category,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </em>
            </span>
            <span>
              {r.amount != null && money(+r.amount)}
              <em>{r.due}</em>
            </span>
            <mark>{r.stage}</mark>
            <ChevronRight size={15} />
          </button>
        ))
      )}
    </div>
  );
  return (
    <>
      {single && (
        <div className="tools filters">
          <input
            type="search"
            placeholder={"Filter " + label(view).toLowerCase()}
            aria-label="Filter records"
            value={term}
            onChange={(e) => {
              filter(e.target.value);
              paginate(0);
            }}
          />
          {modules[view] && (
            <Select
              aria-label="Work filter"
              value={scope}
              onChange={(e) => {
                refine(e.target.value);
                paginate(0);
              }}
            >
              <option value="all">All records</option>
              <option value="mine">Assigned to me</option>
              <option value="today">Due today</option>
              <option value="overdue">Overdue</option>
              <option value="stale">Unchanged for 7 days</option>
            </Select>
          )}
          {stages(view).length > 0 && (
            <Select
              aria-label="Status"
              value={stage}
              onChange={(e) => {
                select(e.target.value);
                paginate(0);
              }}
            >
              <option value="">All statuses</option>
              {stages(view).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          )}
          {modules[view] && (
            <button
              onClick={() => {
                archive(!archived);
                paginate(0);
              }}
            >
              {archived ? "Show current" : "Show archived"}
            </button>
          )}
          {admin && rows.length > 0 && !loading && (
            <button onClick={() => exportPage(rows)}>
              <Download size={15} />
              Export page
            </button>
          )}
        </div>
      )}
      {calendar && (
        <label className="tools">
          <CalendarDays size={18} />
          Scheduled for
          <input
            type="date"
            required
            value={date}
            onChange={(e) => {
              if (e.target.value) {
                choose(e.target.value);
                paginate(0);
              }
            }}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p>Loading records…</p>
      ) : (
        <>
          {(overview || analytics) && (
            <div className="tiles">
              {Object.entries(counts).map(([k, v]) => (
                <button className="panel" key={k} onClick={() => go(k)}>
                  <em>
                    {overview ? "Open " : ""}
                    {label(k)}
                  </em>
                  <strong>{v}</strong>
                </button>
              ))}
            </div>
          )}
          {overview ? (
            <>
              <h2>
                <CheckSquare />
                Open tasks
              </h2>
              {by("tasks").some((t) => t.due && t.due <= day()) && (
                <p role="status">Tasks due today or overdue need attention.</p>
              )}
              {list(
                by("tasks")
                  .sort((a, b) =>
                    (a.due || "9999").localeCompare(b.due || "9999"),
                  )
                  .slice(0, 8),
              )}
              <button onClick={() => go("tasks")}>
                View all tasks <ArrowRight size={15} />
              </button>
              {nova && (
                <>
                  <h2>
                    <Clock3 />
                    Recent requests
                  </h2>
                  {list(
                    [...by("enquiry"), ...by("home")]
                      .sort((a, b) =>
                        b.details.created_at.localeCompare(
                          a.details.created_at,
                        ),
                      )
                      .slice(0, 5),
                  )}
                </>
              )}
            </>
          ) : analytics ? (
            nova ? (
              <Analytics />
            ) : (
              <p>Totals include all current records.</p>
            )
          ) : (
            <>
              <p>
                {global
                  ? "Up to five matches per module"
                  : Object.values(counts).reduce((a, b) => a + b, 0) +
                    " records"}
              </p>
              {view === "deals" && !stage ? (
                <div className="lanes">
                  {stages(view).map((s) => (
                    <section
                      key={s}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        move(
                          e.dataTransfer.getData("application/x-crm-deal"),
                          s,
                        );
                      }}
                    >
                      <h2>{s}</h2>
                      {list(rows.filter((r) => r.stage === s))}
                    </section>
                  ))}
                </div>
              ) : (
                list(rows)
              )}
              {!global && pages > 1 && (
                <div className="tools">
                  <button disabled={!page} onClick={() => paginate(page - 1)}>
                    Previous
                  </button>
                  {page + 1} / {pages}
                  <button
                    disabled={page + 1 >= pages}
                    onClick={() => paginate(page + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
