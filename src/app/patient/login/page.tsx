"use client";

/**
 * Patient sign-in. Email first: Supabase sends a one-time link (returns through
 * /auth/callback) and, when the email template includes {{ .Token }}, a code the
 * patient can type here instead. Patients who set a password in their profile
 * can also sign in with it.
 */

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, FileSearch, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Alert, Button, Field, Input, Segmented, describedBy } from "@/components/ds";
import { PatientHelp } from "@/components/patient/PatientShell";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

export default function PatientLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"link" | "password">("link");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [verifying, setVerifying] = useState(false);

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = code.replace(/\D/g, "");
    if (token.length < 6) {
      setCodeError("Enter the code from the email.");
      return;
    }
    setVerifying(true);
    setCodeError("");
    const { error: err } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: "email" });
    setVerifying(false);
    if (err) {
      setCodeError("That code is wrong or has expired. Check the latest email, or send a new one.");
      return;
    }
    router.replace("/patient/dashboard/");
  };

  const handlePassword = async () => {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter the email address you gave the lab.");
      document.getElementById("patient-email")?.focus();
      return;
    }
    if (!password) {
      setError("Enter your password.");
      document.getElementById("patient-password")?.focus();
      return;
    }
    setLoading(true);
    setError("");
    const { error: err } = await supabase.auth.signInWithPassword({ email: address, password });
    setLoading(false);
    if (err) {
      setError(
        /rate/i.test(err.message)
          ? "Too many attempts. Please wait a few minutes and try again."
          : "Email or password is wrong. If you never set a password, use an email link instead.",
      );
      return;
    }
    router.replace("/patient/dashboard/");
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace("/patient/dashboard/");
    });
  }, [router]);

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "password") return handlePassword();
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
            <li>2. Tap the sign-in link, or type the code below.</li>
            <li>3. Your reports will open here.</li>
          </ol>
          <form onSubmit={(e) => void verifyCode(e)} noValidate className="mt-6 flex flex-col gap-3 border-t border-line pt-6 text-left">
            <Field id="patient-code" label="Email has a code? Type it here" error={codeError || undefined}>
              <Input
                id="patient-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ""));
                  setCodeError("");
                }}
                placeholder="123456"
                className="tabular text-center text-lg tracking-[0.4em]"
                aria-invalid={codeError ? true : undefined}
                aria-describedby={describedBy("patient-code", { error: codeError })}
              />
            </Field>
            <Button type="submit" variant="secondary" block loading={verifying}>
              {verifying ? "Checking…" : "Sign in with code"}
            </Button>
          </form>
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
              Sign in with the email you gave the lab to see every report linked to it.
            </p>
          </div>

          <form onSubmit={handleLogin} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">
            <Segmented<"link" | "password">
              label="Sign in with"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError("");
              }}
              options={[
                { value: "link", label: "Email link or code" },
                { value: "password", label: "Password" },
              ]}
            />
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
            {mode === "password" ? (
              <Field id="patient-password" label="Password">
                <Input
                  id="patient-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError("");
                  }}
                />
              </Field>
            ) : null}
            <Button type="submit" size="lg" block loading={loading} icon={mode === "password" && !loading ? <KeyRound /> : undefined} trailingIcon={loading || mode === "password" ? undefined : <ArrowRight />}>
              {mode === "password" ? (loading ? "Signing in…" : "Sign in") : loading ? "Sending link…" : "Email me a sign-in link"}
            </Button>
            <p className="flex items-start gap-2 text-sm leading-6 text-fg-subtle">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              {mode === "password"
                ? "Forgot it, or never set one? Switch to an email link, then set a new password in your profile."
                : "We'll email you a one-time sign-in link. Only reports linked to that email are shown."}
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
