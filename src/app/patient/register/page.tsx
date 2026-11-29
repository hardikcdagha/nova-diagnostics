"use client";

/**
 * /patient/register — patient sign-up with magic-link verification.
 *
 * Collects full name, email and mobile. The mobile is stored in user_metadata
 * for future phone verification and is NOT used to match reports. Reports are
 * matched only by the verified email.
 */

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";
import { Alert, Button, Field, Input, describedBy } from "@/components/ds";
import { PatientHelp } from "@/components/patient/PatientShell";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

type Key = "fullName" | "email" | "mobile";
const ids: Record<Key, string> = { fullName: "reg-name", email: "reg-email", mobile: "reg-mobile" };

export default function PatientRegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: "", email: "", mobile: "" });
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

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    const found: Partial<Record<Key, string>> = {};
    if (!form.fullName.trim()) found.fullName = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = "Enter the email address you gave the lab.";
    if (form.mobile && !isValidIndianMobile(form.mobile)) found.mobile = "Enter a 10-digit Indian mobile number, or leave it blank.";
    setErrors(found);
    const first = (Object.keys(found) as Key[])[0];
    if (first) {
      document.getElementById(ids[first])?.focus();
      return;
    }

    setLoading(true);
    const { error: authError } = await supabase.auth.signInWithOtp({
      email: form.email.trim().toLowerCase(),
      options: {
        emailRedirectTo: "https://novadiagnosticslab.com/auth/callback/",
        data: {
          full_name: form.fullName.trim(),
          // Stored for future phone verification; never used to match reports.
          mobile_unverified: form.mobile ? normalizeIndianMobile(form.mobile) : "",
        },
      },
    });
    setLoading(false);

    if (authError) {
      setSubmitError(
        authError.message.toLowerCase().includes("rate")
          ? "Too many attempts. Please wait a few minutes and try again."
          : "We couldn't create your account just now. Please try again, or call the lab for help.",
      );
      return;
    }
    setSent(true);
  };

  if (sent) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10 sm:py-16">
        <div role="status" className="rounded-lg border border-line bg-surface p-6 text-center shadow-sm sm:p-8">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-teal-50 text-accent">
            <Mail className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">Confirm your email</h1>
          <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">We sent a confirmation link to</p>
          <p className="mt-1 break-all font-semibold text-fg">{form.email.trim().toLowerCase()}</p>
          <p className="mt-4 text-sm leading-6 text-fg-muted">Tap the link in that email and your account is ready. Your reports will open straight away.</p>
          <p className="mt-6 rounded-md bg-surface-muted px-4 py-3 text-sm text-fg-muted">Not there after a minute? Check your spam or junk folder.</p>
          <button type="button" onClick={() => setSent(false)} className="mt-5 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10 sm:py-16">
      <div className="text-center">
        <h1 className="font-display text-display-lg font-medium text-fg">Create your account</h1>
        <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
          See all your Nova reports in one place. Use the same email you give the lab when you book.
        </p>
      </div>

      <form onSubmit={handleRegister} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">
        <Field id={ids.fullName} label="Full name" required error={errors.fullName}>
          <Input
            id={ids.fullName}
            value={form.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            autoComplete="name"
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={describedBy(ids.fullName, { error: errors.fullName })}
          />
        </Field>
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
        <Field id={ids.mobile} label="Mobile number" optional hint="Kept on your account so the lab can reach you." error={errors.mobile}>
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
        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}
        <Button type="submit" size="lg" block loading={loading} trailingIcon={loading ? undefined : <ArrowRight />}>
          {loading ? "Sending link…" : "Create account"}
        </Button>
      </form>

      <p className="text-center text-sm text-fg-subtle">
        Already have an account?{" "}
        <Link href="/patient/login" className="font-semibold text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
      <PatientHelp message="Hello Nova Diagnostics, I need help creating my patient account." />
    </div>
  );
}
