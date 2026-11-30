"use client";

/**
 * Users (admins only): who can sign in to the staff workspace. Invite someone
 * by email with a role and an optional name; they get an email with a link
 * to set their password. Change roles, resend an invite, send a password
 * reset, or remove and restore access.
 */

import { useCallback, useEffect, useState } from "react";
import { KeyRound, MailPlus, Pencil, RefreshCw, RotateCcw, Send, ShieldCheck, UserMinus, UserRound } from "lucide-react";
import { Alert, Badge, Button, Card, Field, Input, Skeleton, Table, TBody, TD, TH, THead, TR, useFeedback } from "@/components/ds";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { cn } from "@/lib/utils";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

type Role = "admin" | "staff";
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

const ROLES: Array<{ value: Role; label: string; hint: string }> = [
  { value: "staff", label: "Staff", hint: "Orders, results, bills, reports and requests. Can't delete records, see doctor statements or manage users." },
  { value: "admin", label: "Admin", hint: "Everything, including publishing reports, deleting records, doctor statements and managing users." },
];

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

function when(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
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
    return <Alert tone="warning" title="Admins only">Only an admin can manage users.</Alert>;
  }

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
    if (role === r.role) return;
    const ok = await confirm({
      title: role === "admin" ? `Make ${r.full_name || r.email} an admin?` : `Change ${r.full_name || r.email} to staff?`,
      description: ROLES.find((x) => x.value === role)!.hint,
      confirmLabel: role === "admin" ? "Make admin" : "Change to staff",
    });
    if (ok) await update(r, { role }, "Role changed");
  };

  const setAccess = async (r: StaffRow, active: boolean) => {
    if (!active) {
      const ok = await confirm({
        title: `Remove ${r.full_name || r.email}'s access?`,
        description: "They won't be able to sign in to the staff workspace. Their past work stays on record, and you can restore access any time.",
        confirmLabel: "Remove access",
        tone: "danger",
      });
      if (!ok) return;
    }
    await update(r, { active }, active ? "Access restored" : "Access removed");
  };

  const active = (rows ?? []).filter((r) => r.active);
  const removed = (rows ?? []).filter((r) => !r.active);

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
          <h2 className="font-semibold text-fg">Invite a user</h2>
          <p className="mt-1 text-sm text-fg-subtle">They&apos;ll get an email from Nova Diagnostics with a link to set their password, then sign in with this email.</p>
          <form
            className="mt-4 flex flex-col gap-4"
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
              <div className="grid gap-3 sm:grid-cols-2">
                {ROLES.map((r) => (
                  <label
                    key={r.value}
                    className={cn(
                      "flex cursor-pointer gap-3 rounded-lg border p-3.5 transition-colors",
                      form.role === r.value ? "border-fg bg-surface" : "border-line bg-surface hover:border-line-strong",
                    )}
                  >
                    <input type="radio" name="inv-role" value={r.value} checked={form.role === r.value} onChange={() => setForm((f) => ({ ...f, role: r.value }))} className="mt-1 accent-current" />
                    <span>
                      <span className="flex items-center gap-1.5 font-medium text-fg">
                        {r.value === "admin" ? <ShieldCheck className="size-4" aria-hidden="true" /> : <UserRound className="size-4" aria-hidden="true" />}
                        {r.label}
                      </span>
                      <span className="mt-0.5 block text-sm text-fg-subtle">{r.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex gap-2">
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
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Role</TH>
                <TH>Status</TH>
                <TH>Last sign-in</TH>
                <TH className="text-right">Actions</TH>
              </TR>
            </THead>
            <TBody>
              {[...active, ...removed].map((r) => {
                const me = Boolean(myEmail && r.email && myEmail.toLowerCase() === r.email.toLowerCase());
                const pending = r.active && !r.password_set;
                return (
                  <TR key={r.id} className={cn(!r.active && "opacity-60")}>
                    <TD>
                      {editing?.id === r.id ? (
                        <form
                          className="flex items-center gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void update(r, { full_name: editing.name.trim() || null }, "Name saved").then((ok) => ok && setEditing(null));
                          }}
                        >
                          <Input aria-label="Name" className="h-8 w-48" value={editing.name} autoFocus onChange={(e) => setEditing({ id: r.id, name: e.target.value })} />
                          <Button size="sm" type="submit" loading={busy === r.id}>
                            Save
                          </Button>
                          <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <div className="flex items-start gap-2">
                          <div className="min-w-0">
                            <p className="font-medium text-fg">
                              {r.full_name || <span className="text-fg-subtle">No name</span>}
                              {me ? <span className="ml-2 text-xs font-normal text-fg-subtle">(you)</span> : null}
                            </p>
                            <p className="text-xs text-fg-subtle">{r.email ?? "-"}</p>
                          </div>
                          <button type="button" aria-label={`Edit ${r.email}'s name`} onClick={() => setEditing({ id: r.id, name: r.full_name ?? "" })} className="mt-0.5 text-fg-subtle hover:text-fg">
                            <Pencil className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </TD>
                    <TD>
                      <select
                        aria-label={`Role for ${r.email}`}
                        value={r.role}
                        disabled={me || !r.active || busy === r.id}
                        onChange={(e) => void changeRole(r, e.target.value as Role)}
                        className="h-8 rounded-md border border-line-input bg-surface px-2 text-sm text-fg disabled:opacity-70"
                      >
                        {ROLES.map((x) => (
                          <option key={x.value} value={x.value}>
                            {x.label}
                          </option>
                        ))}
                      </select>
                    </TD>
                    <TD>
                      {!r.active ? (
                        <Badge tone="neutral">Access removed</Badge>
                      ) : pending ? (
                        <Badge tone="warning" dot>
                          Invite pending
                        </Badge>
                      ) : (
                        <Badge tone="success" dot>
                          Active
                        </Badge>
                      )}
                      {pending && r.invited_at ? <p className="mt-1 text-xs text-fg-subtle">Invited {when(r.invited_at)}</p> : null}
                    </TD>
                    <TD className="text-sm text-fg-muted">{when(r.last_sign_in_at) ?? "Never"}</TD>
                    <TD>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {r.active && pending ? (
                          <Button size="sm" variant="secondary" icon={<Send />} disabled={busy === r.id} onClick={() => void sendLink(r, "resend")}>
                            Resend invite
                          </Button>
                        ) : null}
                        {r.active && !pending && !me ? (
                          <Button size="sm" variant="secondary" icon={<KeyRound />} disabled={busy === r.id} onClick={() => void sendLink(r, "reset")}>
                            Send password reset
                          </Button>
                        ) : null}
                        {!me && r.active ? (
                          <Button size="sm" variant="ghost" icon={<UserMinus />} className="text-danger hover:text-danger" disabled={busy === r.id} onClick={() => void setAccess(r, false)}>
                            Remove access
                          </Button>
                        ) : null}
                        {!r.active ? (
                          <Button size="sm" variant="secondary" icon={<RotateCcw />} disabled={busy === r.id} onClick={() => void setAccess(r, true)}>
                            Restore access
                          </Button>
                        ) : null}
                      </div>
                    </TD>
                  </TR>
                );
              })}
              {rows.length === 0 && !loadError ? (
                <TR>
                  <TD colSpan={5} className="py-8 text-center text-sm text-fg-subtle">
                    No users yet.
                  </TD>
                </TR>
              ) : null}
            </TBody>
          </Table>
        )}
      </Card>

      <p className="text-xs text-fg-subtle">
        Removing access stops someone signing in; their past work stays on record. You can&apos;t remove your own access or admin role, and the last admin always keeps access.
      </p>
    </div>
  );
}
