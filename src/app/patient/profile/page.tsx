"use client";

import { PatientSelect } from "@/components/forms/PatientSelect";
import { ageAt, today } from "@/components/patient/profile";
import { useState, type FormEvent, type ReactNode } from "react";
import { KeyRound, LogOut, Mail, MonitorSmartphone, UserRound } from "lucide-react";
import { Alert, Button, Card, Field, Input, Skeleton, describedBy, useFeedback } from "@/components/ds";
import { MobileCheck } from "@/components/patient/MobileCheck";
import { VerifyProfile } from "@/components/patient/VerifyProfile";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession, type PatientUser } from "@/components/patient/usePatientSession";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { formatDateTimeIST } from "@/lib/format";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

const REDIRECT = "https://novadiagnosticslab.com/auth/callback/";

export default function PatientProfilePage() {
  const { user, refresh } = usePatientSession();
  return (
    <AccountFrame user={user} title="Profile and security" description="Your name, contact details and how you sign in.">
      {user ? (
        <>
          {user.failed?<Alert tone="warning">Your saved profile could not load. <button onClick={()=>void refresh()}>Retry</button></Alert>:<DetailsCard key={user.id + user.linkState} user={user} onSaved={refresh} />}
          <MobileCheck key={"mobile" + user.phone} user={user} onChange={refresh} />
          <EmailCard user={user} />
          <PasswordCard user={user} onSaved={refresh} />
          <SessionsCard user={user} />
        </>
      ) : (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading your profile">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </AccountFrame>
  );
}

function Section({ icon, title, description, children }: { icon: ReactNode; title: string; description: ReactNode; children: ReactNode }) {
  return (
    <Card padded={false}>
      <div className="flex items-start gap-3 border-b border-line px-5 py-4 sm:px-6">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-teal-50 text-accent [&_svg]:size-4" aria-hidden="true">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold text-fg">{title}</h2>
          <p className="mt-0.5 text-sm text-fg-subtle">{description}</p>
        </div>
      </div>
      <div className="px-5 py-5 sm:px-6">{children}</div>
    </Card>
  );
}

/* ---------- Name and mobile ---------- */

function DetailsCard({ user, onSaved }: { user: PatientUser; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [dob,setDob]=useState(user.dob);
  const [years,setYears]=useState(user.recordedAge);
  const [sex,setSex]=useState(user.sex);
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const [saving, setSaving] = useState(false);
  const dirty = (!dob && years!==user.recordedAge) || dob!==user.dob || sex!==user.sex || name.trim() !== user.name || normalizeIndianMobile(phone) !== user.phone;

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found: typeof errors = {};
    if (name.trim().length < 2) found.name = "Enter your full name.";
    if (phone.trim() && !isValidIndianMobile(phone)) found.phone = "Enter a 10-digit Indian mobile number, or leave it blank.";
    setErrors(found);
    if (found.name || found.phone) {
      document.getElementById(found.name ? "pf-name" : "pf-phone")?.focus();
      return;
    }
    if(dob && (dob>today() || dob<"1900-01-01")){toast({tone:"danger",title:"Check your date of birth"});return;}
    if (!dob && years && (!/^\d{1,3}$/.test(years) || Number(years)>120)) {
      toast({tone:"danger",title:"Enter an age from 0 to 120."}); return;
    }
    setSaving(true);
    const {error}=await supabase.from("patient_details").upsert({
      owner_id:user.id,full_name:name.trim(),mobile:normalizeIndianMobile(phone)||null,birth_date:dob||null,age_years:!dob && years ? Number(years) : null,sex:sex.toLowerCase()||null,
    }).select("owner_id").single();
    setSaving(false);
    if (error) {
      toast({ tone: "danger", title: "Couldn't save your details", description: "Check your connection and try again." });
      return;
    }
    await onSaved();
    toast({ tone: "success", title: "Details saved" });
  };

  return (
    <Section icon={<UserRound />} title="Your details" description="Nova staff can find your saved details when registering you for tests.">
      <VerifyProfile state={user.linkState} email={user.email} onChange={onSaved} editing={dirty} />
      <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="pf-name" label="Full name" required error={errors.name}>
            <Input
              id="pf-name"
              value={name}
              autoComplete="name"
              onChange={(e) => {
                setName(e.target.value);
                setErrors((x) => ({ ...x, name: undefined }));
              }}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={describedBy("pf-name", { error: errors.name })}
            />
          </Field>
          <Field id="pf-phone" label="Mobile number" optional hint="For booking updates on call or WhatsApp." error={errors.phone}>
            <Input
              id="pf-phone"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="98765 43210"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setErrors((x) => ({ ...x, phone: undefined }));
              }}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={describedBy("pf-phone", { hint: !errors.phone, error: errors.phone })}
            />
          </Field>
          <Field id="pf-dob" label="Date of birth" optional hint={ageAt(dob) ? `Age today · ${ageAt(dob)} years. Updated for your appointment date.` : user.recordedAge ? `Last recorded age · ${user.recordedAge} years. Add a birth date to calculate age automatically.` : "Used to calculate your age on the appointment date."}>
            <Input id="pf-dob" type="date" autoComplete="bday" max={today()} value={dob} onChange={e=>setDob(e.target.value)}/>
          </Field>
          <Field id="pf-sex" label="Sex" optional>
            <PatientSelect id="pf-sex" value={sex} clearable options={["Female","Male","Other"]} onChange={setSex}/>
          </Field>
          {!dob && <Field id="pf-years" label="Age in years" optional hint="If you know your date of birth, enter it above to keep your age up to date.">
            <Input id="pf-years" inputMode="numeric" maxLength={3} value={years} onChange={e=>setYears(e.target.value)}/>
          </Field>}
        </div>
        {user.recordedAddress && (
          <div className="wrap-anywhere text-sm">
            <p className="font-semibold">Address on your lab record</p>
            <p className="mt-1">{user.recordedAddress}</p>
            <p className="mt-1 text-fg-subtle">You can change the collection address when booking a home visit.</p>
          </div>
        )}
        <p className="text-sm text-fg-subtle">
          The name printed on a report comes from the lab&apos;s records. To correct it, WhatsApp or call the lab.
        </p>
        <div className="flex justify-end">
          <Button type="submit" loading={saving} disabled={!dirty}>
            {saving ? "Saving…" : "Save details"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/* ---------- Email ---------- */

function EmailCard({ user }: { user: PatientUser }) {
  const { confirm } = useFeedback();
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState(user.pendingEmail ?? "");

  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setError("Enter a valid email address.");
      document.getElementById("pf-email")?.focus();
      return;
    }
    if (next === user.email) {
      setError("That's already your sign-in email.");
      return;
    }
    const ok = await confirm({
      title: "Change your sign-in email?",
      description:
        "Reports linked directly to your account will stay here. Reports linked only by your old email will no longer appear. Give the lab your updated email for future visits.",
      confirmLabel: "Send confirmation",
    });
    if (!ok) return;
    setSending(true);
    const { error: err } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: REDIRECT });
    setSending(false);
    if (err) {
      setError(/rate/i.test(err.message) ? "Too many attempts. Please wait a few minutes." : /registered|exists|already/i.test(err.message) ? "That email is already used by another account." : "We couldn't send the confirmation. Please try again.");
      return;
    }
    setSentTo(next);
    setEditing(false);
    setEmail("");
  };

  return (
    <Section icon={<Mail />} title="Sign-in email" description="Where we send sign-in links and codes.">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="break-all font-medium text-fg">{user.email}</p>
            <p className="text-sm text-fg-subtle">Verified</p>
          </div>
          {!editing ? (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              Change email
            </Button>
          ) : null}
        </div>
        {sentTo ? (
          <Alert tone="info" title="Confirm your new email">
            We sent a confirmation link to <b className="break-all">{sentTo}</b>. The change completes when you open it. Depending on settings, your current email may get a link too.
          </Alert>
        ) : null}
        {editing ? (
          <form onSubmit={(e) => void send(e)} noValidate className="flex flex-col gap-4 rounded-lg border border-line bg-canvas p-4">
            <Field id="pf-email" label="New email" error={error || undefined}>
              <Input
                id="pf-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy("pf-email", { error })}
              />
            </Field>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setError("");
                }}
              >
                Cancel
              </Button>
              <Button type="submit" loading={sending}>
                {sending ? "Sending…" : "Send confirmation link"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </Section>
  );
}

/* ---------- Password ---------- */

function PasswordCard({ user, onSaved }: { user: PatientUser; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [nonce, setNonce] = useState("");
  const [needNonce, setNeedNonce] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setOpen(false);
    setPw("");
    setPw2("");
    setNonce("");
    setNeedNonce(false);
    setError("");
  };

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pw.length < 8) return setError("Use at least 8 characters.");
    if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return setError("Use a mix of letters and numbers.");
    if (pw !== pw2) return setError("The two passwords don't match.");
    if (needNonce && !/^\d{6,10}$/.test(nonce.trim())) return setError("Enter the code from the email we just sent.");
    setSaving(true);
    setError("");
    const { error: err } = await supabase.auth.updateUser({
      password: pw,
      ...(needNonce ? { nonce: nonce.trim() } : {}),
      data: { password_set: true },
    });
    if (err) {
      const msg = err.message.toLowerCase();
      if (!needNonce && (msg.includes("reauthentication") || msg.includes("nonce"))) {
        // Project asks for a fresh code before a password change: email one.
        await supabase.auth.reauthenticate();
        setNeedNonce(true);
        setSaving(false);
        setError("");
        return;
      }
      setSaving(false);
      setError(
        msg.includes("weak") || msg.includes("pwned") || msg.includes("characters")
          ? "That password is too easy to guess. Try a longer one."
          : msg.includes("same")
            ? "That's your current password. Choose a new one."
            : msg.includes("nonce") || msg.includes("expired")
              ? "That code is wrong or has expired. Try again."
              : "We couldn't save the password. Please try again.",
      );
      return;
    }
    setSaving(false);
    reset();
    await onSaved();
    toast({ tone: "success", title: user.passwordSet ? "Password changed" : "Password set", description: "You can now sign in with your email and password." });
  };

  return (
    <Section
      icon={<KeyRound />}
      title="Password"
      description={user.passwordSet ? "You can sign in with a password or an email link." : "Optional. Email links and codes always work."}
    >
      {!open ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-fg-muted">{user.passwordSet ? "A password is set for this account." : "No password set. You sign in with email links."}</p>
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            {user.passwordSet ? "Change password" : "Set a password"}
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pf-pw" label="New password" hint="At least 8 characters, letters and numbers.">
              <Input id="pf-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-describedby="pf-pw-hint" />
            </Field>
            <Field id="pf-pw2" label="Type it again">
              <Input id="pf-pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </Field>
          </div>
          {needNonce ? (
            <Field id="pf-nonce" label="Code from your email" hint={`For your security we emailed a code to ${user.email}.`}>
              <Input
                id="pf-nonce"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                value={nonce}
                onChange={(e) => setNonce(e.target.value.replace(/\D/g, ""))}
                className="tabular tracking-[0.3em]"
                aria-describedby="pf-nonce-hint"
              />
            </Field>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              {saving ? "Saving…" : "Save password"}
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

/* ---------- Sessions ---------- */

function SessionsCard({ user }: { user: PatientUser }) {
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState(false);

  const signOutEverywhere = async () => {
    const ok = await confirm({
      title: "Sign out on all devices?",
      description: "Every phone, tablet and computer signed in to this account will be signed out, including this one.",
      confirmLabel: "Sign out everywhere",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "global" });
    setBusy(false);
    if (error) toast({ tone: "danger", title: "Couldn't sign out everywhere", description: "Please try again." });
  };

  return (
    <Section icon={<MonitorSmartphone />} title="Devices" description="Where your account is signed in.">
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-fg-subtle">Last sign-in</dt>
          <dd className="text-fg">{user.lastSignInAt ? formatDateTimeIST(user.lastSignInAt) : "Not recorded"}</dd>
        </div>
        <div>
          <dt className="text-fg-subtle">Account created</dt>
          <dd className="text-fg">{formatDateTimeIST(user.createdAt)}</dd>
        </div>
      </dl>
      <div className="mt-5 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-fg-muted">Lost a phone or used a shared computer? Sign out everywhere.</p>
        <Button variant="secondary" size="sm" icon={<LogOut />} loading={busy} onClick={() => void signOutEverywhere()}>
          Sign out everywhere
        </Button>
      </div>
    </Section>
  );
}
