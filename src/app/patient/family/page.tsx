"use client";

/**
 * /patient/family — people this patient books tests for. Rows belong to the
 * signed-in account only (row security on family_members).
 */

import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Mail, MessageCircle, Pencil, Plus, Trash2, Users } from "lucide-react";
import { withTitle } from "@/lib/lab/titles";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { Alert, Button, Card, Drawer, EmptyState, Field, Input, Skeleton, useFeedback } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession } from "@/components/patient/usePatientSession";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Member = { booking_email_verified?: boolean; id: string; full_name: string; relation: string; date_of_birth: string | null; sex: string | null; mobile: string | null; email: string | null };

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
      description: "Nova will email an approval link to the address on their lab record. They have 15 minutes to approve sharing past and future reports with your account. No code is needed. Either of you can stop sharing at any time.",
      confirmLabel: "Send approval link",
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
      else if (data.state === "unavailable") setError("Check the name and add the date of birth if Nova has one on file. At least one contact must match. If you need to update the lab record, contact Nova.");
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
          !member.mobile && !member.email ? "Add an email or mobile number on file at the lab to request reports." :
          "They can approve report sharing by email without another code. Include their date of birth if Nova has it on file."}
      </p>
      <div className="flex flex-wrap gap-2">
        {approved ? (
          <Button size="sm" href={`/patient/dashboard/#member=${member.id}`}>View reports</Button>
        ) : member.mobile || member.email ? (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void change("request")}>
            {pending ? "Resend email" : "Request approval"}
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

  const closeMember = useCallback(() => setEdit(null), []);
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
    const { data, error: err } = await db.from("family_members").select("id, full_name, relation, date_of_birth, sex, mobile, email, booking_email_verified").order("created_at");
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
      description="Book tests for your family and view the reports they share with you."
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

      {edit && user ? <MemberDrawer accountEmail={user.email} member={edit === "new" ? null : edit} onClose={closeMember} onSaved={load} /> : null}
    </AccountFrame>
  );
}

type Channel = "email" | "mobile";
type Receipt = { channel: Channel; challenge: string };
type Step =
  | { kind: "details" }
  | { kind: "choose"; channels: Channel[] }
  | { kind: "code"; sent: Receipt; first?: Receipt; alternate?: Channel }
  | { kind: "more"; first: Receipt };

const channelName = (channel: Channel) => channel === "email" ? "Email" : "WhatsApp";
const otherChannel = (channel: Channel) => channel === "email" ? "mobile" : "email";
const onlyLabel = (channel: Channel) => channel === "email" ? "Save email only" : "Save number only";

function MemberDrawer({ accountEmail, member, onClose, onSaved }: { accountEmail: string; member: Member | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({
    full_name: member?.full_name ?? "",
    relation: member?.relation ?? "parent",
    date_of_birth: member?.date_of_birth ?? "",
    sex: member?.sex ?? "",
    mobile: member?.mobile ?? "",
    email: member?.email ?? "",
  });
  const [updateLab, setUpdateLab] = useState(false);
  const [includeReports, setIncludeReports] = useState(true);
  const hasBoth = Boolean(f.email.trim() && f.mobile.trim());
  const canRequest = f.relation !== "self" && f.email.trim().toLowerCase() !== accountEmail.trim().toLowerCase()
    && Boolean(f.email.trim() || f.date_of_birth);
  const syncNumber = hasBoth && updateLab;
  const [step, setStep] = useState<Step>({ kind: "details" });
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const first = step.kind === "code" || step.kind === "more" ? step.first : undefined;
  const set = (k: keyof typeof f, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setErr("");
  };
  const today = new Date().toISOString().slice(0, 10);
  const destination = (channel: Channel) => f[channel].trim();
  const current = step.kind === "code" ? step.sent.channel : null;
  // Follow the first challenge through resend, verification and optional
  // second-contact handling. Switching channels starts a fresh challenge.
  const purposeFor = (channel?: Channel | null) => {
    const share = channel && canRequest && includeReports;
    if (syncNumber) return share && channel === "email" ? "both" : "mobile";
    if (!share) return "booking";
    return channel === "mobile" ? "phone_reports" : "reports";
  };
  const purpose = purposeFor(first?.channel ?? current);
  const withReports = purpose === "reports" || purpose === "phone_reports" || purpose === "both";
  const codeId = current === "email" ? "fm-email-code" : "fm-phone-code";
  useEffect(() => {
    if (!wait) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);
  useEffect(() => {
    if (step.kind === "code") document.getElementById(codeId)?.focus();
    else if (step.kind !== "details") document.getElementById("fm-next")?.focus();
  }, [step, codeId]);

  const submit = async (op: "prepare" | "start" | "finish" | "next" | "only", channel?: Channel) => {
    if (busy) return;
    const email = f.email.trim().toLowerCase();
    const phone = f.mobile.trim();
    if (f.full_name.trim().length < 2) return setErr("Enter their full name.");
    if (!email && !phone) return setErr("Add an email address or WhatsApp number.");
    if (email && !/^[^\s,;<>@"()]+@[^\s,;<>@"()]+\.[^\s,;<>@"()]+$/.test(email)) return setErr("Check the email address.");
    if (phone && !isValidIndianMobile(phone)) return setErr("Check the mobile number, or use email only.");
    if (f.date_of_birth && f.date_of_birth > today) return setErr("The date of birth can't be in the future.");
    if (op === "finish" && code.length !== 6) return setErr("Enter the six-digit code.");
    setBusy(true);
    setErr("");
    try {
      const requestPurpose = op === "start" ? purposeFor(channel) : purpose;
      const reports = ["reports","phone_reports","both"].includes(requestPurpose);
      const entry = {
        purpose: requestPurpose,
        id: member?.id ?? null,
        full_name: f.full_name.trim(),
        relation: f.relation,
        date_of_birth: f.date_of_birth || null,
        sex: f.sex || null,
        mobile: phone ? normalizeIndianMobile(phone) : null,
        email: email || null,
        delivery: channel,
      };
      const { data, error } = await db.functions.invoke("family-contact-otp", {
        body: {
          op, entry,
          challenge: op === "finish" && step.kind === "code" ? step.sent.challenge : first?.challenge,
          emailCode: op === "finish" && current === "email" ? code : undefined,
          phoneCode: op === "finish" && current === "mobile" ? code : undefined,
        },
      });
      if (error || !data) throw new Error();
      if (data.state === "saved") {
        await onSaved();
        const updates = [
          data.mobileUpdated && "Mobile updated at Nova",
          data.reportsShared && "Reports shared",
          reports && !data.reportsShared && "Booking saved. Check their lab details or request an email approval link for reports.",
          first && op === "finish" && syncNumber && !data.mobileUpdated && "Booking contact saved. Lab record unchanged.",
        ].filter(Boolean);
        toast({ tone: "success", title: member ? "Saved" : "Added", description: updates.join(" · ") || entry.full_name });
        onClose();
      } else if (data.state === "choose") {
        const channels = (["email", "mobile"] as const).filter(key => data[key]);
        setStep({ kind: "choose", channels });
      } else if (data.state === "pending" && channel) {
        setCode("");
        setWait(60);
        const canSwitch = step.kind === "choose" ? step.channels.length === 2 : step.kind === "code" && step.alternate;
        setStep({ kind: "code", sent: {channel,challenge:data.challenge}, first, alternate: canSwitch ? otherChannel(channel) : undefined });
      } else if (data.state === "more" && step.kind === "code") {
        setStep({kind:"more", first:step.sent});
        setWait(0);
        setCode("");
      } else {
        const messages: Record<string,string> = {
          invalid: "Check their contact details and date of birth.",
          duplicate: "This person is already in Family. Edit their saved details instead.",
          limited: "Please wait a minute before requesting another code. If you’ve tried several times, try again later.",
          incorrect: "Check the code and try again. Use the most recent one.",
          expired: "This verification is no longer valid. Check the details and start again.",
          phone_failed: "We couldn’t send the WhatsApp code. Check the number or try again later.",
          email_failed: "We couldn’t send the email code. Check the address or try again later.",
        };
        if (data.state === "expired") setStep({kind:"details"});
        if (data.state === "phone_failed" || data.state === "email_failed") {
          if (first) setStep({kind:"more",first});
          else if (step.kind === "code") setStep({kind:"choose",channels:step.alternate ? ["email","mobile"] : [step.sent.channel]});
        }
        setErr(messages[data.state] ?? "We couldn’t verify these details. Please try again.");
      }
    } catch {
      setErr("We couldn’t complete the request. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const back = () => {
    if (step.kind === "details") return onClose();
    setStep({kind:"details"});
    setCode("");
    setErr("");
    setWait(0);
  };
  const primary = () => {
    if (step.kind === "details") void submit("prepare");
    if (step.kind === "code") void submit("finish");
  };
  const title = step.kind === "details" ? (member ? "Edit family member" : "Add a family member")
    : step.kind === "choose" ? "Choose how to verify"
    : step.kind === "more" ? channelName(step.first.channel) + " verified"
    : "Enter the code";

  return (
    <Drawer
      open
      onClose={onClose}
      title={title}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={back}>
            {step.kind === "details" ? "Cancel" : "Edit details"}
          </Button>
          {(step.kind === "details" || step.kind === "code") && (
            <Button loading={busy} onClick={primary}>
              {step.kind === "details" ? "Continue" : first ? "Verify and save" : "Verify"}
            </Button>
          )}
        </div>
      }
    >
      <form className="flex min-w-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); primary(); }}>
        {err ? <Alert tone="danger">{err}</Alert> : null}
        {step.kind === "choose" ? (
          <>
            <p tabIndex={-1} id="fm-next" className="text-sm text-fg-muted outline-none">
              {syncNumber
                ? "Changing the number at the lab requires both contacts. Choose email first to include reports."
                : "Choose where to send one code. Only share it with the family member’s permission."}
            </p>
            {canRequest && (!syncNumber || step.channels.includes("email")) && (
              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 text-sm">
                <input id="fm-share" type="checkbox" disabled={busy} checked={includeReports}
                  onChange={e => setIncludeReports(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-current" />
                <span>
                  <strong>Include report sharing</strong>
                  <span className="mt-1 block text-fg-muted">If their details match Nova’s records, sharing the code lets you book tests and see their past and future reports until either of you stops sharing. Uncheck for bookings only.</span>
                  {!syncNumber && step.channels.includes("mobile") && <span className="mt-1 block text-fg-muted">For a shared mobile number, use their registered email instead.</span>}
                </span>
              </label>
            )}
            {step.channels.map(channel => (
              <button type="button" key={channel} disabled={busy}
                onClick={() => void submit("start",channel)}
                aria-label={"Send " + (channel === "email" ? "email" : "WhatsApp") + " code"}
                aria-describedby={"fm-destination-" + channel}
                className="flex min-w-0 items-center gap-3 rounded-md border border-line bg-surface-muted px-4 py-3 text-left text-fg transition-colors hover:border-current focus-visible:outline-offset-2 disabled:opacity-60">
                {channel === "email" ? <Mail className="size-5 shrink-0" aria-hidden /> : <MessageCircle className="size-5 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{channel === "email" ? "Send email code" : "Send WhatsApp code"}</span>
                  <span id={"fm-destination-" + channel} className="block break-all text-sm text-fg-muted">{destination(channel)}</span>
                </span>
                <ArrowRight className="size-4 shrink-0" aria-hidden />
              </button>
            ))}
            {syncNumber && includeReports && canRequest && <p className="text-sm text-fg-muted">Starting with WhatsApp verifies the number change only.</p>}
          </>
        ) : step.kind === "more" ? (
          <>
            <div id="fm-next" tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold outline-none">
              <CheckCircle2 className="size-5 shrink-0" aria-hidden />
              <span className="break-all">{destination(step.first.channel)}</span>
            </div>
            <p className="text-sm text-fg-muted">
              To save both contacts, verify {step.first.channel === "email" ? "the WhatsApp number" : "the email address"} too.
              You can skip this step and save just the verified contact.
            </p>
            <div className="flex flex-col gap-3 rounded-md border border-line p-4">
              <p className="break-all text-sm font-semibold">{destination(otherChannel(step.first.channel))}</p>
              <Button block loading={busy} onClick={() => void submit("next",otherChannel(step.first.channel))}>
                {step.first.channel === "email" ? "Send WhatsApp code" : "Send email code"}
              </Button>
            </div>
            <Button block variant="secondary" disabled={busy} onClick={() => void submit("only")}>
              {onlyLabel(step.first.channel)}
            </Button>
            <p className="text-sm text-fg-muted">{syncNumber ? "Saving just one contact leaves the lab mobile unchanged." : "These changes apply to your Family list only."}</p>
          </>
        ) : step.kind === "code" ? (
          <>
            <p className="text-sm text-fg-muted" role="status">
              We sent a six-digit code to <strong className="break-all text-fg">{destination(step.sent.channel)}</strong>. It expires in 10 minutes.
            </p>
            <Field id={codeId} label={channelName(step.sent.channel)+" code"}>
              <Input id={codeId} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy || wait > 0} onClick={() => void submit(first ? "next" : "start",step.sent.channel)}>
                {wait ? "Resend in " + wait + "s" : "Resend code"}
              </Button>
              {step.alternate && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void submit("start",step.alternate)}>
                  {step.alternate === "mobile" ? "Use WhatsApp instead" : "Use email instead"}
                </Button>
              )}
            </div>
            {first && <Button block variant="secondary" disabled={busy} onClick={() => void submit("only")}>{onlyLabel(first.channel)}</Button>}
            <p className="text-sm text-fg-muted">{withReports ? "Enter the code only if they agree to share their past and future reports with you. Ask for just the code, not the private link." : "This code is for bookings only and won’t grant report access."}
              {syncNumber && " Both codes are needed to change the lab mobile."}</p>
          </>
        ) : (
          <fieldset className="flex min-w-0 flex-col gap-4" disabled={busy}>
            {member && <p className="text-sm text-fg-muted">Changing personal or contact details ends any existing report sharing. You can request it again.</p>}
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
            <Field id="fm-dob" label="Date of birth" optional hint="Needed for shared numbers and for reports if Nova has it on file.">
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
              {hasBoth ? (
                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input id="fm-sync-mobile" type="checkbox" checked={syncNumber} className="mt-0.5 size-5 shrink-0 accent-current"
                    onChange={e => setUpdateLab(e.target.checked)} />
                  <span>
                    <strong>Update their mobile at Nova if it’s changed</strong>
                    <span className="mt-1 block text-fg-muted">Requires a code from their registered email and one from the new number. For a shared number, enter their date of birth.</span>
                  </span>
                </label>
              ) : <p className="text-sm text-fg-muted">For report sharing, enter their registered email or their personal WhatsApp number and date of birth. A shared number needs email approval.</p>}
            </fieldset>
          </fieldset>
        )}
      </form>
    </Drawer>
  );
}
