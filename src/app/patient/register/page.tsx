"use client";

/**
 * /patient/register — patient sign-up, confirmed with an emailed code or link.
 *
 * Name, sex and date of birth tell two people on one email or number apart.
 * Reports show for the confirmed email. A typed mobile shows nothing until the
 * patient proves it from their account (MobileCheck).
 */

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Alert, Button, Checkbox, Field, Input, describedBy } from "@/components/ds";
import { PatientSelect } from "@/components/forms/PatientSelect";
import { AuthLayout } from "@/components/patient/AuthLayout";
import { EmailCode } from "@/components/patient/EmailCode";
import { ageAt, today } from "@/components/patient/profile";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { getWhatsappUrl, isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Key = "fullName" | "sex" | "dob" | "email" | "mobile" | "agree";
const ids: Record<Key, string> = { fullName: "reg-name", sex: "reg-sex", dob: "reg-dob", email: "reg-email", mobile: "reg-mobile", agree: "reg-agree" };

export default function PatientRegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: "", sex: "", dob: "", email: "", mobile: "" });
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [submitError, setSubmitError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace("/patient/dashboard");
    });
  }, [router]);

  const set = (k: Key, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const email = form.email.trim().toLowerCase();
  const send = async () => {
    const failed = await supabase.auth
      .signInWithOtp({
        email,
        options: {
          emailRedirectTo: "https://novadiagnosticslab.com/auth/callback/",
          data: {
            full_name: form.fullName.trim(),
            sex: form.sex,
            date_of_birth: form.dob,
            // Only typed, so it never shows a report. See MobileCheck.
            mobile_unverified: form.mobile ? normalizeIndianMobile(form.mobile) : "",
          },
        },
      })
      .then((r) => r.error, (e: Error) => e);
    if (!failed) return "";
    return failed.message.toLowerCase().includes("rate")
      ? "Too many attempts. Please wait a few minutes and try again."
      : "We couldn't send the code just now. Please try again, or call the lab for help.";
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setSubmitError("");
    const found: Partial<Record<Key, string>> = {};
    if (form.fullName.trim().length < 2) found.fullName = "Enter your full name.";
    if (!form.sex) found.sex = "Choose one.";
    if (!form.dob || form.dob > today() || form.dob < "1900-01-01") found.dob = "Enter your date of birth.";
    else if (Number(ageAt(form.dob)) < 18) found.dob = "Accounts are for adults. A parent can create one and add a child under Family.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) found.email = "Enter a valid email address.";
    if (form.mobile && !isValidIndianMobile(form.mobile)) found.mobile = "Enter a 10-digit Indian mobile number, or leave it blank.";
    if (!agreed) found.agree = "Please agree before continuing.";
    setErrors(found);
    const first = (Object.keys(ids) as Key[]).find((k) => found[k]);
    if (first) {
      document.getElementById(ids[first])?.focus();
      return;
    }
    setLoading(true);
    const problem = await send();
    setLoading(false);
    if (problem) setSubmitError(problem);
    else setSent(true);
  };

  if (sent) {
    return (
      <AuthLayout>
        <EmailCode email={email} title="Confirm your email" action="Confirm and open my account" send={send}
          onVerified={() => router.replace("/patient/dashboard/")} onBack={() => setSent(false)} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h1 className="font-display text-display-md font-medium text-fg">Create your account</h1>
      <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">
        Use the email you gave the lab and its reports show here. Gave only a mobile number? You can add those reports once you’ve signed up. Already registered?{" "}
        <Link href="/patient/login" className="font-semibold text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>

      <form onSubmit={handleRegister} noValidate className="mt-7 flex flex-col gap-5">
        <Field id={ids.fullName} label="Full name" required hint="As it appears on your reports." error={errors.fullName}>
          <Input
            id={ids.fullName}
            value={form.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            autoComplete="name"
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={describedBy(ids.fullName, { hint: true, error: errors.fullName })}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id={ids.sex} label="Sex" required error={errors.sex}>
            <PatientSelect
              id={ids.sex}
              value={form.sex}
              options={["Female", "Male", "Other"]}
              onChange={(v) => set("sex", v)}
              aria-invalid={errors.sex ? true : undefined}
              aria-describedby={describedBy(ids.sex, { error: errors.sex })}
            />
          </Field>
          <Field id={ids.dob} label="Date of birth" required error={errors.dob}>
            <Input
              id={ids.dob}
              type="date"
              autoComplete="bday"
              min="1900-01-01"
              max={today()}
              value={form.dob}
              onChange={(e) => set("dob", e.target.value)}
              aria-invalid={errors.dob ? true : undefined}
              aria-describedby={describedBy(ids.dob, { error: errors.dob })}
            />
          </Field>
        </div>
        <Field id={ids.email} label="Email address" required error={errors.email}>
          <Input
            id={ids.email}
            type="email"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={describedBy(ids.email, { error: errors.email })}
          />
        </Field>
        <Field id={ids.mobile} label="Mobile number" optional hint="For booking updates. Reports saved under it show only once it’s confirmed as yours." error={errors.mobile}>
          <Input
            id={ids.mobile}
            value={form.mobile}
            onChange={(e) => set("mobile", e.target.value)}
            placeholder="98765 43210"
            autoComplete="tel-national"
            inputMode="tel"
            aria-invalid={errors.mobile ? true : undefined}
            aria-describedby={describedBy(ids.mobile, { hint: true, error: errors.mobile })}
          />
        </Field>
        <div>
          <Checkbox
            id={ids.agree}
            checked={agreed}
            onChange={(e) => {
              setAgreed(e.target.checked);
              setErrors((x) => ({ ...x, agree: undefined }));
            }}
            aria-invalid={errors.agree ? true : undefined}
            aria-describedby={describedBy(ids.agree, { error: errors.agree })}
            label={
              <>
                Nova may keep these details to show my reports and manage my bookings, as the{" "}
                <Link href="/privacy-policy/" target="_blank" className="font-medium text-accent hover:underline">privacy policy</Link> explains.
              </>
            }
          />
          {errors.agree ? <p id={`${ids.agree}-error`} className="mt-1 text-sm font-medium text-danger">{errors.agree}</p> : null}
        </div>
        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
        <Button type="submit" size="lg" block loading={loading} trailingIcon={loading ? undefined : <ArrowRight />}>
          {loading ? "Sending code…" : "Create account"}
        </Button>
        <p className="text-sm leading-6 text-fg-subtle">No password needed. We&apos;ll email you a code to confirm it&apos;s you.</p>
      </form>

      <p className="mt-8 text-sm text-fg-muted">
        Need help? <a href={getWhatsappUrl("Hello Nova Diagnostics, I need help creating my patient account.")} className="font-semibold text-accent hover:underline">WhatsApp the lab</a>.
      </p>
    </AuthLayout>
  );
}
