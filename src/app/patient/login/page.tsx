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
import { AuthLayout } from "@/components/patient/AuthLayout";
import { siteConfig } from "@/config/site";
import { getCallUrl, getWhatsappUrl } from "@/lib/utils";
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
    <AuthLayout>
      {sent ? (
        <div role="status">
          <span className="grid size-12 place-items-center rounded-full bg-teal-50 text-accent">
            <Mail className="size-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">Check your email</h1>
          <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">
            We sent a sign-in link to <b className="break-all font-semibold text-fg">{email.trim().toLowerCase()}</b>. Open it on this device, or type the code from the email.
          </p>
          <form onSubmit={(e) => void verifyCode(e)} noValidate className="mt-6 flex flex-col gap-3">
            <Field id="patient-code" label="Code from the email" error={codeError || undefined}>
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
                className="tabular text-center text-xl tracking-[0.45em]"
                aria-invalid={codeError ? true : undefined}
                aria-describedby={describedBy("patient-code", { error: codeError })}
              />
            </Field>
            <Button type="submit" size="lg" block loading={verifying}>
              {verifying ? "Checking…" : "Sign in"}
            </Button>
          </form>
          <p className="mt-5 text-sm text-fg-muted">Not there after a minute? Check spam or junk.</p>
          <button type="button" onClick={() => setSent(false)} className="mt-2 text-sm font-semibold text-accent underline-offset-4 hover:underline">
            Use a different email
          </button>
        </div>
      ) : (
        <>
          <h1 className="font-display text-display-md font-medium text-fg">Sign in</h1>
          <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">Use the email you gave the lab. New here? <Link href="/patient/register" className="font-semibold text-accent underline-offset-4 hover:underline">Create an account</Link></p>

          <form onSubmit={handleLogin} noValidate className="mt-7 flex flex-col gap-5">
            <Segmented<"link" | "password">
              label="Sign in with"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setError("");
              }}
              options={[
                { value: "link", label: "Email code" },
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
              {mode === "password" ? (loading ? "Signing in…" : "Sign in") : loading ? "Sending…" : "Continue"}
            </Button>
            <p className="flex items-start gap-2 text-sm leading-6 text-fg-subtle">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
              {mode === "password"
                ? "Forgot it, or never set one? Use an email code, then set a password in your profile."
                : "We'll email you a one-time link and code. No password to remember."}
            </p>
          </form>

          {error && !error.startsWith("Enter") ? (
            <Alert tone="info" className="mt-5">
              If this keeps happening, WhatsApp or call the lab and we&apos;ll send your report directly.
            </Alert>
          ) : null}

          <div className="mt-8 flex items-center gap-3 text-xs uppercase tracking-[0.12em] text-fg-subtle">
            <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
          </div>

          <Link
            href="/reports"
            className="group mt-6 flex items-center justify-between gap-4 rounded-lg border border-line-strong bg-surface px-4 py-3.5 transition-colors hover:border-ink-300"
          >
            <span className="flex items-center gap-3">
              <FileSearch className="size-5 text-fg-muted" aria-hidden="true" />
              <span>
                <span className="block font-medium text-fg">Open one report without signing in</span>
                <span className="block text-sm text-fg-subtle">With the report number and your mobile</span>
              </span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>

          <p className="mt-8 text-sm text-fg-muted">
            Need help? <a href={getWhatsappUrl("Hello Nova Diagnostics, I need help signing in to see my reports.")} className="font-semibold text-accent hover:underline">WhatsApp the lab</a> or call{" "}
            <a href={getCallUrl()} className="font-semibold text-accent hover:underline">{siteConfig.displayPhone}</a>.
          </p>
        </>
      )}
    </AuthLayout>
  );
}
