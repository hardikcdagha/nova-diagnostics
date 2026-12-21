"use client";

/**
 * /patient/family — people this patient books tests for. Rows belong to the
 * signed-in account only (row security on family_members).
 */

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import { withTitle } from "@/lib/lab/titles";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Alert, Button, Card, Drawer, EmptyState, Field, Input, Skeleton, useFeedback } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Member = { id: string; full_name: string; relation: string; date_of_birth: string | null; sex: string | null; mobile: string | null; email: string | null };

const RELATIONS = [
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "parent", label: "Parent" },
  { value: "sibling", label: "Brother or sister" },
  { value: "grandparent", label: "Grandparent" },
  { value: "self", label: "Myself" },
  { value: "other", label: "Other" },
];
const relationLabel = (r: string) => RELATIONS.find((x) => x.value === r)?.label ?? r;

function ageFrom(dob: string | null) {
  if (!dob) return null;
  const d = new Date(`${dob}T00:00:00`);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) y -= 1;
  return y;
}

function Sharing({ member, state, refresh }: {
  member: Member;
  state?: string;
  refresh: () => Promise<void>;
}) {
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const approved = state === "approved";
  const pending = state === "pending";
  const change = async (op: "request" | "remove") => {
    const sending = op === "request";
    const accepted = await confirm(sending ? {
      title: `Request access for ${member.full_name}?`,
      description: "Nova will email them at the address on their lab record. They’ll see your account email and have 15 minutes to agree to share past and future reports. Either of you can stop sharing at any time.",
      confirmLabel: "Send email",
    } : {
      title: approved ? "Stop sharing reports?" : "Cancel this request?",
      description: "This removes the Family link for reports. Bookings and reports sent directly to your account stay available.",
      confirmLabel: approved ? "Remove access" : "Cancel request",
      tone: "danger",
    });
    if (!accepted) return;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await db.functions.invoke("family-report-access", { body: { op, member: member.id } });
      if (error || !data || data.state === "failed") throw new Error();
      if (data.state === "limited") setError("Please wait before requesting another email. The latest link works for 15 minutes.");
      else if (data.state === "unavailable") setError("Check the name, date of birth and mobile against the lab record. If these match, ask Nova to check the email on file.");
      else if (data.state === "pending") toast({ tone: "success", title: "Approval email sent" });
      else if (data.state === "removed") toast({ tone: "success", title: approved ? "Sharing stopped" : "Request cancelled" });
      else if (data.state !== "approved") throw new Error();
    } catch {
      setError("We couldn’t complete the request. Check your connection and try again.");
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-2 border-t border-line pt-3">
      <p className="text-sm text-fg-muted" role="status">
        {approved ? "Past and future reports shared" : pending ? "Waiting for email approval · Link valid for 15 minutes" :
          !member.mobile && !member.email ? "Add an email or mobile number on file at the lab to request reports." : "Ask to see past and future reports in My reports."}
      </p>
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <Button size="sm" href={`/patient/dashboard/#member=${member.id}`}>View reports</Button>
        ) : member.mobile || member.email ? (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void change("request")}>
            {pending ? "Resend email" : "Verify reports"}
          </Button>
        ) : null}
        {(approved || pending) && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change("remove")}>
            {approved ? "Remove access" : "Cancel request"}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-fg">{error}</p>}
    </div>
  );
}

export default function FamilyPage() {
  const { user } = usePatientSession();
  const { toast, confirm } = useFeedback();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Member | "new" | null>(null);

  const [sharing, setSharing] = useState<Record<string, string> | null>(null);
  const refresh = useCallback(async () => {
    const { data, error } = await db.rpc("nova_family_status");
    setSharing(error ? null : data ?? {});
  }, []);
  const waiting = Object.values(sharing ?? {}).includes("pending");
  useEffect(() => {
    if (!user) return;
    function update() { if (!document.hidden) void refresh(); }
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    const timer = waiting ? window.setInterval(update, 12000) : undefined;
    return () => {
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
      window.clearInterval(timer);
    };
  }, [user, refresh, waiting]);

  const load = useCallback(async () => {
    const { data, error: err } = await db.from("family_members").select("id, full_name, relation, date_of_birth, sex, mobile, email").order("created_at");
    if (err) {
      setError(/schema cache|does not exist/i.test(err.message) ? "Family members aren't available yet." : "We couldn't load your family list. Please try again.");
      setMembers(null);
      return;
    }
    setError("");
    setMembers((data ?? []) as Member[]);
    await refresh();
  }, [refresh]);

  useEffect(() => {
    if (!user) return;
    void Promise.resolve().then(load);
  }, [user, load]);

  const remove = async (m: Member) => {
    const ok = await confirm({
      title: `Remove ${m.full_name}?`,
      description: "This ends Family report sharing and cancels pending requests. Past bookings and reports sent directly to you stay available.",
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!ok) return;
    const { error: err } = await db.from("family_members").delete().eq("id", m.id);
    if (err) toast({ tone: "danger", title: "Couldn't remove", description: "Please try again." });
    else {
      toast({ tone: "success", title: "Removed" });
      await load();
    }
  };

  return (
    <AccountFrame
      user={user}
      title="Family"
      description="Book tests for your family and request access to their reports."
      actions={
        <Button size="sm" icon={<Plus />} onClick={() => setEdit("new")} disabled={!user || !!error}>
          Add person
        </Button>
      }
    >
      {error ? (
        <Alert tone="warning">
          {error}
          <Button size="sm" className="ml-2" variant="secondary" onClick={() => void load()}>Try again</Button>
        </Alert>
      ) : !members ? (
        <Skeleton className="h-48 w-full" />
      ) : members.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            icon={<Users />}
            title="No family members yet"
            description="Add your parents, spouse or children to book for them faster."
          />
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {members.map((m) => {
            const age = ageFrom(m.date_of_birth);
            return (
              <li key={m.id}>
                <Card className="flex h-full flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-fg break-words">{withTitle(m.full_name, m.sex, age)}</p>
                    <p className="text-sm text-fg-muted">
                      {[relationLabel(m.relation), age != null ? `${age} y` : null, m.sex ? m.sex[0].toUpperCase() + m.sex.slice(1) : null].filter(Boolean).join(" · ")}
                    </p>
                    {m.email ? <p className="break-all text-sm text-fg-subtle">{m.email}</p> : null}
                    {m.mobile ? <p className="text-sm text-fg-subtle">{m.mobile}</p> : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" icon={<Pencil />} aria-label={`Edit ${m.full_name}`} onClick={() => setEdit(m)} />
                    <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label={`Remove ${m.full_name}`} onClick={() => void remove(m)} />
                  </div>
                  </div>
                  {m.relation !== "self" && (sharing ? (
                    <Sharing key={[m.full_name, m.mobile, m.email, m.date_of_birth, m.sex, m.relation].join("|")} member={m} state={sharing[m.id]} refresh={refresh} />
                  ) : <Button size="sm" variant="ghost" onClick={() => void refresh()}>Check report access</Button>)}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      <Button href="/book/" variant="secondary" className="self-start">
        Book a test for someone
      </Button>

      {edit && user ? <MemberDrawer member={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={load} /> : null}
    </AccountFrame>
  );
}

type Challenge = { challenge: string; email: boolean; mobile: boolean };

function MemberDrawer({ member, onClose, onSaved }: { member: Member | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({
    full_name: member?.full_name ?? "",
    relation: member?.relation ?? "parent",
    date_of_birth: member?.date_of_birth ?? "",
    sex: member?.sex ?? "",
    mobile: member?.mobile ?? "",
    email: member?.email ?? "",
    preferred: "email",
  });
  const [pending, setPending] = useState<Challenge | null>(null);
  const [emailCode, setEmailCode] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr("");
  };
  const today = new Date().toISOString().slice(0, 10);

  const save = async (resend = false) => {
    if (busy) return;
    const email = f.email.trim().toLowerCase();
    const phone = f.mobile.trim();
    if (f.full_name.trim().length < 2) return setErr("Enter their full name.");
    if (!email && !phone) return setErr("Add an email address or WhatsApp number.");
    if (email && !/^[^\s,;<>@"()]+@[^\s,;<>@"()]+\.[^\s,;<>@"()]+$/.test(email)) return setErr("Check the email address.");
    if (phone && !isValidIndianMobile(phone)) return setErr("Check the mobile number, or use email only.");
    if (f.date_of_birth && f.date_of_birth > today) return setErr("The date of birth can't be in the future.");
    const verify = pending && !resend;
    if (verify && ((pending.email && emailCode.length !== 6) || (pending.mobile && phoneCode.length !== 6))) {
      return setErr("Enter all six digits of each requested code.");
    }
    setBusy(true);
    setErr("");
    try {
      const entry = {
        id: member?.id ?? null,
        full_name: f.full_name.trim(),
        relation: f.relation,
        date_of_birth: f.date_of_birth || null,
        sex: f.sex || null,
        mobile: phone ? normalizeIndianMobile(phone) : null,
        email: email || null,
        preferred: f.preferred,
      };
      const { data, error } = await db.functions.invoke("family-contact-otp", {
        body: verify ? { op: "finish", entry, challenge: pending.challenge, emailCode, phoneCode } : { op: "start", entry },
      });
      if (error || !data) throw new Error();
      if (data.state === "saved") {
        await onSaved();
        toast({ tone: "success", title: member ? "Saved" : "Added", description: entry.full_name });
        onClose();
      } else if (data.state === "pending") {
        setEmailCode("");
        setPhoneCode("");
        setPending(data);
        if (resend) toast({tone: "success", title: "New codes sent"});
      } else {
        const messages: Record<string,string> = {
          invalid: "Check their contact details and date of birth.",
          duplicate: "This person is already in Family. Edit their saved details instead.",
          limited: "Please wait at least a minute before asking for another code. If you’ve tried several times, try again later.",
          incorrect: "Check the code and try again. Only the latest codes work.",
          expired: "These codes are no longer valid. Request new codes.",
          phone_failed: "We couldn’t deliver a WhatsApp code. Check the mobile number or use email only.",
          email_failed: "We couldn’t deliver the email code. Check the address and try again.",
        };
        if (data.state === "phone_failed" || data.state === "email_failed") setPending(null);
        setErr(messages[data.state] ?? "We couldn’t verify these details. Please try again.");
      }
    } catch {
      setErr("We couldn’t complete the request. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={pending ? "Verify contact details" : member ? `Edit ${member.full_name}` : "Add a family member"}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => {
            if (!pending) return onClose();
            setErr("");
            setPending(null);
          }}>
            {pending ? "Edit details" : "Cancel"}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {pending ? "Verify and save" : "Continue"}
          </Button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {err ? <Alert tone="danger">{err}</Alert> : null}
        {pending ? (
          <>
            <p className="text-sm text-fg-muted" role="status">Enter the codes sent for <strong>{f.full_name}</strong>. They expire in 10 minutes.</p>
            {pending.email && (
              <Field id="fm-email-code" label="Email code" hint={f.email}>
                <Input id="fm-email-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                  value={emailCode} onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ""))} />
              </Field>
            )}
            {pending.mobile && (
              <Field id="fm-phone-code" label="WhatsApp code" hint={f.mobile}>
                <Input id="fm-phone-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                  value={phoneCode} onChange={(e) => setPhoneCode(e.target.value.replace(/\D/g, ""))} />
              </Field>
            )}
            <Button type="button" size="sm" variant="secondary" className="self-start" disabled={busy} onClick={() => void save(true)}>
              {pending.email && pending.mobile ? "Resend codes" : "Resend code"}
            </Button>
            <p className="text-sm text-fg-muted">This verifies booking details. Sharing lab reports requires separate approval.</p>
          </>
        ) : (
          <>
            {member && <p className="text-sm text-fg-muted">Changing these details ends report sharing. You can ask for approval again after saving.</p>}
            <Field id="fm-name" label="Full name">
              <Input id="fm-name" value={f.full_name} maxLength={120} onChange={(e) => set("full_name", e.target.value)} autoComplete="off" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field id="fm-rel" label="Relation">
                <PatientSelect id="fm-rel" value={f.relation} onChange={value => set("relation", value)} options={RELATIONS} />
              </Field>
              <Field id="fm-sex" label="Sex" optional>
                <PatientSelect id="fm-sex" value={f.sex} onChange={value => set("sex", value)}
                  options={["Female", "Male", "Other"].map(label => ({ value: label.toLowerCase(), label }))} clearable />
              </Field>
            </div>
            <Field id="fm-dob" label="Date of birth" optional hint="Used to fill in the age when booking.">
              <Input id="fm-dob" type="date" max={today} value={f.date_of_birth} onChange={(e) => set("date_of_birth", e.target.value)} aria-describedby="fm-dob-hint" />
            </Field>
            <fieldset className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
              <legend className="pr-2 text-sm font-semibold">Enter at least one contact</legend>
              <Field id="fm-email" label="Email address">
                <Input id="fm-email" type="email" autoComplete="off" value={f.email} maxLength={254} onChange={(e) => set("email", e.target.value)} />
              </Field>
              <Field id="fm-mobile" label="Mobile number for WhatsApp">
                <Input id="fm-mobile" inputMode="tel" autoComplete="off" value={f.mobile} onChange={(e) => set("mobile", e.target.value)} />
              </Field>
              {f.mobile.trim() && f.email.trim() && (
                <Field id="fm-prefer" label="Preferred code delivery">
                  <PatientSelect id="fm-prefer" value={f.preferred} onChange={v => set("preferred",v)} options={[{value:"email",label:"Email"},{value:"mobile",label:"WhatsApp"}]} />
                </Field>
              )}
              <p className="text-sm text-fg-muted">Continue to send a code to each new contact. If both match one lab record, one code is enough. Your own verified contacts are skipped.</p>
            </fieldset>
          </>
        )}
      </form>
    </Drawer>
  );
}
