"use client";
import { loginDestination } from "@/components/patient/profile";

/**
 * Patient sign-in. Email first: Supabase sends a one-time link (returns through
 * /auth/callback) and, when the email template includes {{ .Token }}, a code the
 * patient can type here instead. Patients who set a password in their profile
 * can also sign in with it.
 */

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";
import { Alert, Button, Field, Input, Segmented, describedBy } from "@/components/ds";
import { EmailCode } from "@/components/patient/EmailCode";
import { AuthLayout } from "@/components/patient/AuthLayout";
import { siteConfig } from "@/config/site";
import { getCallUrl, getWhatsappUrl } from "@/lib/utils";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

export default function PatientLoginPage() {
  const router = useRouter();
  useEffect(()=>{
    const next=new URLSearchParams(location.search).get("next");
    try{if(next)sessionStorage.setItem("nova.return",loginDestination());else sessionStorage.removeItem("nova.return")}catch{}
  },[]);
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"link" | "password">("link");
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [emailError, setEmailError] = useState("");

  const handlePassword = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setPasswordError("");
      setError("");
      setEmailError("Enter your email address.");
      document.getElementById("patient-email")?.focus();
      return;
    }
    if (!password) {
      setError("");
      setPasswordError("Enter your password.");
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
          : "Email or password is wrong. If you never set a password, use an email code instead.",
      );
      return;
    }
    router.replace(loginDestination());
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace(loginDestination());
    });
  }, [router]);

  const address = email.trim().toLowerCase();
  const send = async () => {
    try { sessionStorage.setItem("nova.return", loginDestination()); } catch {}
    const failed = await supabase.auth
      .signInWithOtp({ email: address, options: { emailRedirectTo: "https://novadiagnosticslab.com/auth/callback/" } })
      .then((r) => r.error, () => ({ message: "offline" }));
    if (!failed) return "";
    if (failed.message === "offline") return "We couldn't connect just now. Check your connection and try again.";
    return failed.message.toLowerCase().includes("rate")
      ? "Too many attempts. Please wait a few minutes and try again."
      : "We couldn't send the code. Please try again, or call the lab for help.";
  };
  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    if (mode === "password") return handlePassword();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setPasswordError("");
      setError("");
      setEmailError("Enter your email address.");
      document.getElementById("patient-email")?.focus();
      return;
    }
    setLoading(true);
    setError("");
    const problem = await send();
    setLoading(false);
    if (problem) setError(problem);
    else setSent(true);
  };

  return (
    <AuthLayout>
      {sent ? (
        <EmailCode email={address} title="Check your email" action="Sign in" send={send}
          onVerified={() => router.replace(loginDestination())} onBack={() => setSent(false)} />
      ) : (
        <>
          <h1 className="font-display text-display-md font-medium text-fg">Sign in</h1>
          <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">Use the email on your Nova account. New here? <Link href="/patient/register" className="font-semibold text-accent underline-offset-4 hover:underline">Create an account</Link></p>

          <form onSubmit={handleLogin} noValidate className="mt-7 flex flex-col gap-5">
            <Segmented<"link" | "password">
              label="Sign in with"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setEmailError("");
                setPasswordError("");
                setError("");
              }}
              options={[
                { value: "link", label: "Email code" },
                { value: "password", label: "Password" },
              ]}
            />
            <Field id="patient-email" label="Email address" error={emailError || undefined}>
              <Input
                id="patient-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError("");
                  setError("");
                }}
                placeholder="you@example.com"
                autoComplete="email"
                inputMode="email"
                aria-invalid={emailError ? true : undefined}
                aria-describedby={describedBy("patient-email", { error: emailError })}
              />
            </Field>
            {mode === "password" ? (
              <Field id="patient-password" label="Password" error={passwordError || undefined}>
                <Input
                  id="patient-password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={describedBy("patient-password", { error: passwordError })}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordError("");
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
                : "We'll email you a one-time code. No password to remember."}
            </p>
          </form>

          {error ? (
            <Alert tone="info" className="mt-5">
              {error}
            </Alert>
          ) : null}

          <p className="mt-8 text-sm text-fg-muted">
            Need help? <a href={getWhatsappUrl("Hello Nova Diagnostics, I need help signing in to see my reports.")} className="font-semibold text-accent hover:underline">WhatsApp the lab</a> or call{" "}
            <a href={getCallUrl()} className="font-semibold text-accent hover:underline">{siteConfig.displayPhone}</a>.
          </p>
        </>
      )}
    </AuthLayout>
  );
}
