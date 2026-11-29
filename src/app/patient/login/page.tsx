"use client";

/**
 * Patient sign-in stays email-based and passwordless. Supabase sends the
 * one-time login link, which returns through /auth/callback.
 */

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, FileSearch, Mail, ShieldCheck } from "lucide-react";
import { Alert, Button, Field, Input, describedBy } from "@/components/ds";
import { PatientHelp } from "@/components/patient/PatientShell";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

export default function PatientLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace("/patient/dashboard");
    });
  }, [router]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter the email address you gave the lab.");
      document.getElementById("patient-email")?.focus();
      return;
    }
    setLoading(true);
    setError("");

    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: address,
        options: { emailRedirectTo: "https://novadiagnosticslab.com/auth/callback/" },
      });

      if (authError) {
        const msg = authError.message.toLowerCase();
        if (msg.includes("rate")) setError("Too many attempts. Please wait a few minutes and try again.");
        else setError("We couldn't send the sign-in link. Please try again, or call the lab for help.");
        return;
      }
      setSent(true);
    } catch {
      setError("We couldn't connect just now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10 sm:py-16">
      {sent ? (
        <div role="status" className="rounded-lg border border-line bg-surface p-6 text-center shadow-sm sm:p-8">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-teal-50 text-accent">
            <Mail className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">Check your email</h1>
          <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">We sent a secure sign-in link to</p>
          <p className="mt-1 break-all font-semibold text-fg">{email.trim().toLowerCase()}</p>
          <ol className="mx-auto mt-6 flex max-w-xs flex-col gap-2 text-left text-sm text-fg-muted">
            <li>1. Open the email from Nova Diagnostics.</li>
            <li>2. Tap the sign-in link.</li>
            <li>3. Your reports will open here.</li>
          </ol>
          <p className="mt-6 rounded-md bg-surface-muted px-4 py-3 text-sm text-fg-muted">Not there after a minute? Check your spam or junk folder.</p>
          <button
            type="button"
            onClick={() => setSent(false)}
            className="mt-5 text-sm font-semibold text-accent underline-offset-4 hover:underline"
          >
            Use a different email
          </button>
        </div>
      ) : (
        <>
          <div className="text-center">
            <h1 className="font-display text-display-lg font-medium text-fg">Your reports</h1>
            <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
              Sign in with the email you gave the lab to see every report linked to it. No password needed.
            </p>
          </div>

          <form onSubmit={handleLogin} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">
            <Field id="patient-email" label="Email address" error={error || undefined}>
              <Input
                id="patient-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                placeholder="you@example.com"
                autoComplete="email"
                inputMode="email"
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy("patient-email", { error })}
              />
            </Field>
            <Button type="submit" size="lg" block loading={loading} trailingIcon={loading ? undefined : <ArrowRight />}>
              {loading ? "Sending link…" : "Email me a sign-in link"}
            </Button>
            <p className="flex items-start gap-2 text-sm leading-6 text-fg-subtle">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              We&apos;ll email you a one-time link. Only reports linked to that email are shown.
            </p>
          </form>

          <Link
            href="/reports"
            className="group flex items-center gap-4 rounded-lg border border-line bg-surface p-5 shadow-xs transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-sm"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-md bg-surface-muted text-fg-subtle">
              <FileSearch className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-fg">Have a report number instead?</span>
              <span className="block text-sm text-fg-subtle">Find one report using its number and your mobile.</span>
            </span>
            <ArrowRight className="size-4 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>

          <p className="text-center text-sm text-fg-subtle">
            First time here?{" "}
            <Link href="/patient/register" className="font-semibold text-accent underline-offset-4 hover:underline">
              Create your account
            </Link>
          </p>

          {error && !error.startsWith("Enter") ? <Alert tone="info">If this keeps happening, WhatsApp or call the lab and we&apos;ll send your report directly.</Alert> : null}
          <PatientHelp message="Hello Nova Diagnostics, I need help signing in to see my reports." />
        </>
      )}
    </div>
  );
}
