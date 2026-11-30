"use client";

/**
 * Users (admins only): who can sign in to the staff workspace. Invite someone
 * by email with a role and an optional name; they get an email with a link
 * to set their password. Change roles, edit names, resend an invite, send a
 * password reset, or remove and restore access.
 */

import { useCallback, useEffect, useState } from "react";
import { KeyRound, MailPlus, MoreHorizontal, Pencil, RefreshCw, RotateCcw, Send, UserMinus, X } from "lucide-react";
import { Alert, Badge, Button, Card, Field, Input, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { OptionIcon, ROLE_OPTIONS, RolePicker, useAnchoredPanel, type Role } from "@/components/admin/RolePicker";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { cn } from "@/lib/utils";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type StaffRow = {
  id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  active: boolean;
  invited_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  password_set: boolean;
};

const ROLE_DETAIL: Record<Role, string> = {
  staff: "Sees Workspace and Reports and Orders: patients, new orders, results, bills, reports, collections and requests.",
  doctor: "Everything staff see, plus Operations: analytics, inventory and the finance day book.",
  admin: "Everything, including publishing reports, deleting records, doctor statements, the test catalogue and managing users.",
};

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

const MESSAGES: Record<string, string> = {
  already_staff: "This person already has access.",
  invalid_fields: "Check the email address and role.",
  forbidden: "Only an admin can do this.",
  unauthorized: "Your session has ended. Sign in again.",
  access_removed: "Restore their access first.",
  no_email: "This user has no email address.",
  not_found: "This user wasn't found.",
};

const dateOnly = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
const timeOnly = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });

function initials(r: StaffRow) {
  const src = r.full_name?.trim() || r.email?.split("@")[0] || "?";
  const parts = src.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

async function callManageStaff(body: Record<string, unknown>) {
  const {
    data: { session },
  } = await db.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/manage-staff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 404) throw new Error("Inviting isn't switched on yet: the manage-staff function needs to be deployed.");
  const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!json.success) throw new Error(MESSAGES[json.error ?? ""] ?? "The email couldn't be sent. Please try again.");
}

/** The ⋯ menu on each row. */
function RowMenu({ items, label }: { items: Array<{ label: string; icon: typeof Pencil; onSelect: () => void; danger?: boolean } | "divider">; label: string }) {
  const { open, setOpen, anchor, panel, style } = useAnchoredPanel(220);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className="grid size-9 place-items-center rounded-md text-fg-subtle outline-none transition-colors hover:bg-surface-muted hover:text-fg focus-visible:shadow-focus"
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div ref={panel} role="menu" style={style} className="fixed z-50 overflow-hidden rounded-lg border border-line bg-surface p-1 shadow-lg">
          {items.map((it, i) =>
            it === "divider" ? (
              <div key={`d${i}`} className="my-1 border-t border-line" />
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  it.onSelect();
                }}
                className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-surface-muted", it.danger ? "text-danger" : "text-fg")}
              >
                <it.icon className="size-4 shrink-0" aria-hidden="true" />
                {it.label}
              </button>
            ),
          )}
        </div>
      ) : null}
    </>
  );
}

export default function UsersPage() {
  const { isAdmin, email: myEmail } = useStaff();
  const { toast, confirm } = useFeedback();
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [form, setForm] = useState<{ email: string; name: string; role: Role }>({ email: "", name: "", role: "staff" });
  const [busy, setBusy] = useState<string>("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc("staff_list_users");
    if (error) {
      setLoadError(/Could not find the function|schema cache/i.test(error.message) ? "Users needs a database update: ask for migration 20261201120000 to be applied." : "Couldn't load users. Refresh to try again.");
      setRows([]);
      return;
    }
    setLoadError("");
    setRows((data ?? []) as StaffRow[]);
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void (async () => load())();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <Alert tone="warning" title="Admins only">
        Only an admin can manage users.
      </Alert>
    );
  }

  const nameOf = (r: StaffRow) => r.full_name || r.email || "this user";

  const update = async (r: StaffRow, patch: Partial<Pick<StaffRow, "role" | "active" | "full_name">>, done: string) => {
    setBusy(r.id);
    const next = { ...r, ...patch };
    const { error } = await db.rpc("staff_update_user", { p_staff_id: r.id, p_role: next.role, p_active: next.active, p_full_name: next.full_name ?? "" });
    setBusy("");
    if (error) {
      toast({ tone: "danger", title: "Couldn't change it", description: error.message });
      return false;
    }
    toast({ tone: "success", title: done });
    await load();
    return true;
  };

  const invite = async () => {
    const email = form.email.trim().toLowerCase();
    if (!EMAIL.test(email)) {
      toast({ tone: "warning", title: "Enter a valid email address" });
      return;
    }
    setBusy("invite");
    try {
      await callManageStaff({ action: "invite", email, full_name: form.name.trim() || null, role: form.role });
      toast({ tone: "success", title: "Invite sent", description: `${email} will get an email to set their password.` });
      setForm({ email: "", name: "", role: "staff" });
      setInviteOpen(false);
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Invite not sent", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const sendLink = async (r: StaffRow, action: "resend" | "reset") => {
    setBusy(r.id);
    try {
      await callManageStaff({ action, staff_id: r.id });
      toast({ tone: "success", title: action === "resend" ? "Invite sent again" : "Password reset sent", description: r.email ?? undefined });
      await load();
    } catch (e) {
      toast({ tone: "danger", title: "Email not sent", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy("");
    }
  };

  const changeRole = async (r: StaffRow, role: Role) => {
    const label = ROLE_OPTIONS.find((o) => o.value === role)?.label ?? role;
    const ok = await confirm({
      title: `Make ${nameOf(r)} ${role === "admin" ? "an" : "a"} ${label.toLowerCase()}?`,
      description: ROLE_DETAIL[role],
      confirmLabel: `Make ${label.toLowerCase()}`,
    });
    if (ok) await update(r, { role }, "Role changed");
  };

  const setAccess = async (r: StaffRow, active: boolean) => {
    if (!active) {
      const ok = await confirm({
        title: `Remove ${nameOf(r)}'s access?`,
        description: "They won't be able to sign in to the staff workspace. Their past work stays on record, and you can restore access any time.",
        confirmLabel: "Remove access",
        tone: "danger",
      });
      if (!ok) return;
    }
    await update(r, { active }, active ? "Access restored" : "Access removed");
  };

  const list = rows ?? [];
  const activeRows = list.filter((r) => r.active);
  const ordered = [...activeRows, ...list.filter((r) => !r.active)];
  const admins = activeRows.filter((r) => r.role === "admin").length;
  const doctors = activeRows.filter((r) => r.role === "doctor").length;
  const pending = activeRows.filter((r) => !r.password_set).length;
  const summary = [
    `${activeRows.length} ${activeRows.length === 1 ? "person" : "people"} with access`,
    `${admins} admin${admins === 1 ? "" : "s"}`,
    `${doctors} doctor${doctors === 1 ? "" : "s"}`,
    `${activeRows.length - admins - doctors} staff`,
    pending ? `${pending} invite${pending === 1 ? "" : "s"} pending` : "",
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Users</h1>
          <p className="mt-1 text-sm text-fg-subtle">Who can sign in to the staff workspace, and what they can do.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} onClick={() => void load()}>
            Refresh
          </Button>
          <Button size="sm" icon={<MailPlus />} onClick={() => setInviteOpen((o) => !o)}>
            Invite user
          </Button>
        </div>
      </div>

      {loadError ? <Alert tone="danger">{loadError}</Alert> : null}

      {inviteOpen ? (
        <Card>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold text-fg">Invite a user</h2>
              <p className="mt-1 text-sm text-fg-subtle">They&apos;ll get an email from Nova Diagnostics with a link to set their password, then sign in with this email.</p>
            </div>
            <button type="button" aria-label="Close" onClick={() => setInviteOpen(false)} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-fg">
              <X className="size-4" />
            </button>
          </div>
          <form
            className="mt-5 flex flex-col gap-5"
            onSubmit={(e) => {
              e.preventDefault();
              void invite();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="inv-email" label="Email">
                <Input id="inv-email" type="email" required placeholder="name@example.com" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </Field>
              <Field id="inv-name" label="Name" optional>
                <Input id="inv-name" placeholder="Full name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-fg">Role</legend>
              <div className="grid gap-3 md:grid-cols-3">
                {ROLE_OPTIONS.map((o) => {
                  const on = form.role === o.value;
                  return (
                    <label
                      key={o.value}
                      className={cn("flex cursor-pointer items-start gap-3 rounded-lg border bg-surface p-3.5 transition-[border-color,box-shadow]", on ? "border-fg shadow-xs" : "border-line hover:border-line-strong")}
                    >
                      <input type="radio" name="inv-role" value={o.value} checked={on} onChange={() => setForm((f) => ({ ...f, role: o.value }))} className="sr-only" />
                      <OptionIcon role={o.value}>
                        <o.icon className="size-4" aria-hidden="true" />
                      </OptionIcon>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-fg">{o.label}</span>
                        <span className="mt-0.5 block text-sm text-fg-subtle">{ROLE_DETAIL[o.value]}</span>
                      </span>
                      <span className={cn("mt-1 grid size-4 shrink-0 place-items-center rounded-full border", on ? "border-fg bg-fg" : "border-line-strong")} aria-hidden="true">
                        {on ? <span className="size-1.5 rounded-full bg-surface" /> : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex gap-2 border-t border-line pt-4">
              <Button type="submit" icon={<Send />} loading={busy === "invite"}>
                Send invite
              </Button>
              <Button type="button" variant="ghost" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card padded={false} className="overflow-hidden">
        {rows === null ? (
          <div className="flex flex-col gap-3 p-6">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <>
            {list.length ? <div className="border-b border-line px-5 py-3 text-sm text-fg-subtle">{summary.join(" · ")}</div> : null}
            <Table>
              <THead>
                <TR>
                  <TH>User</TH>
                  <TH>Role</TH>
                  <TH>Status</TH>
                  <TH>Last sign-in</TH>
                  <TH className="w-12">
                    <span className="sr-only">Actions</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {ordered.map((r) => {
                  const me = Boolean(myEmail && r.email && myEmail.toLowerCase() === r.email.toLowerCase());
                  const invitePending = r.active && !r.password_set;
                  const menu: Array<{ label: string; icon: typeof Pencil; onSelect: () => void; danger?: boolean } | "divider"> = [
                    { label: r.full_name ? "Edit name" : "Add name", icon: Pencil, onSelect: () => setEditing({ id: r.id, name: r.full_name ?? "" }) },
                  ];
                  if (r.active && invitePending) menu.push({ label: "Resend invite", icon: Send, onSelect: () => void sendLink(r, "resend") });
                  if (r.active && !invitePending && !me) menu.push({ label: "Send password reset", icon: KeyRound, onSelect: () => void sendLink(r, "reset") });
                  if (!me && r.active) menu.push("divider", { label: "Remove access", icon: UserMinus, onSelect: () => void setAccess(r, false), danger: true });
                  if (!r.active) menu.push({ label: "Restore access", icon: RotateCcw, onSelect: () => void setAccess(r, true) });
                  return (
                    <TR key={r.id} className={cn(!r.active && "opacity-60", busy === r.id && "animate-pulse")}>
                      <TD>
                        <div className="flex items-center gap-3">
                          <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold", r.role !== "staff" && r.active ? "bg-teal-50 text-accent" : "bg-surface-muted text-fg-muted")}>
                            {initials(r)}
                          </span>
                          {editing?.id === r.id ? (
                            <form
                              className="flex items-center gap-2"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void update(r, { full_name: editing.name.trim() || null }, "Name saved").then((ok) => ok && setEditing(null));
                              }}
                            >
                              <Input aria-label="Name" placeholder="Full name" className="h-9 w-52" value={editing.name} autoFocus onChange={(e) => setEditing({ id: r.id, name: e.target.value })} />
                              <Button size="sm" type="submit" loading={busy === r.id}>
                                Save
                              </Button>
                              <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                                Cancel
                              </Button>
                            </form>
                          ) : (
                            <div className="min-w-0">
                              <p className="flex items-center gap-2">
                                {r.full_name ? (
                                  <span className="truncate font-medium text-fg">{r.full_name}</span>
                                ) : (
                                  <button type="button" onClick={() => setEditing({ id: r.id, name: "" })} className="text-sm text-fg-subtle underline-offset-2 hover:text-fg hover:underline">
                                    Add name
                                  </button>
                                )}
                                {me ? <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-fg-muted">You</span> : null}
                              </p>
                              <p className="truncate text-sm text-fg-subtle">{r.email ?? "-"}</p>
                            </div>
                          )}
                        </div>
                      </TD>
                      <TD>
                        <RolePicker value={r.role} label={`Role for ${r.email}`} disabled={me || !r.active || busy === r.id} onChange={(role) => void changeRole(r, role)} />
                      </TD>
                      <TD>
                        {!r.active ? (
                          <Badge tone="neutral">Access removed</Badge>
                        ) : invitePending ? (
                          <Badge tone="warning" dot>
                            Invite pending
                          </Badge>
                        ) : (
                          <Badge tone="success" dot>
                            Active
                          </Badge>
                        )}
                        {invitePending && r.invited_at ? <p className="mt-1 text-xs text-fg-subtle">Invited {dateOnly(r.invited_at)}</p> : null}
                      </TD>
                      <TD>
                        {r.last_sign_in_at ? (
                          <>
                            <p className="text-sm text-fg">{dateOnly(r.last_sign_in_at)}</p>
                            <p className="text-xs text-fg-subtle">{timeOnly(r.last_sign_in_at)}</p>
                          </>
                        ) : (
                          <span className="text-sm text-fg-subtle">Never</span>
                        )}
                      </TD>
                      <TD className="text-right">
                        <RowMenu items={menu} label={`Actions for ${r.email}`} />
                      </TD>
                    </TR>
                  );
                })}
                {list.length === 0 && !loadError ? (
                  <TR>
                    <TD colSpan={5} className="py-10 text-center text-sm text-fg-subtle">
                      No users yet. Invite someone to get started.
                    </TD>
                  </TR>
                ) : null}
              </TBody>
            </Table>
          </>
        )}
      </Card>

      <p className="text-xs text-fg-subtle">
        Removing access stops someone signing in; their past work stays on record. You can&apos;t remove your own access or admin role, and at least one admin always keeps access.
      </p>
    </div>
  );
}
