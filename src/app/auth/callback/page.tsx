"use client";
import { loginDestination } from "@/components/patient/profile";

/**
 * /auth/callback — Supabase magic-link / OTP callback handler.
 *
 * Static-export compatible (client-side only).
 *
 * Supabase sends patients here after they click the login link in their email.
 * With PKCE flow (default in @supabase/supabase-js v2):
 *   URL contains ?code=xxx  → call exchangeCodeForSession(code)
 * With implicit flow (legacy):
 *   URL hash contains #access_token=xxx → Supabase client auto-detects
 *
 * After session is established, redirect to /patient/dashboard.
 *
 * NOTE (MVP): Supabase's built-in email service is used for sending login links.
 * For production reliability, configure Zoho SMTP or another SMTP provider in
 * Supabase → Project Settings → Auth → SMTP Settings.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
// Must use patientSupabase so the exchanged session is stored in "nova-patient-auth",
// not in the staff storage key. This callback is exclusively for patient magic-link logins.
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";
import { Clock } from "lucide-react";
import { Button } from "@/components/ds";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code");
      const errorParam = params.get("error");
      const errorDescription = params.get("error_description");

      if (errorParam) {
        // Await before setState so it isn't synchronous in the effect body
        await Promise.resolve();
        setError(errorDescription ?? "Authentication failed. Please try again.");
        return;
      }

      const tokenHash = params.get("token_hash");
      const type = params.get("type");
      if (tokenHash && (type === "magiclink" || type === "email_change")) {
        // Links sent by the shared project's sign-in service.
        const { error: err } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
        if (err) {
          setError("This login link has expired or already been used. Please request a new one.");
        } else if (type === "email_change") {
          router.replace("/patient/profile");
        } else {
          router.replace(loginDestination());
          try{sessionStorage.removeItem("nova.return")}catch{}
        }
      } else if (code) {
        // PKCE flow: exchange one-time code for a session
        const { error: err } = await supabase.auth.exchangeCodeForSession(code);
        if (err) {
          setError("This login link has expired or already been used. Please request a new one.");
        } else {
          router.replace(loginDestination());
          try{sessionStorage.removeItem("nova.return")}catch{}
        }
      } else {
        // Implicit flow: Supabase client auto-reads access_token from URL hash
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          router.replace(loginDestination());
          try{sessionStorage.removeItem("nova.return")}catch{}
        } else {
          setError("This login link has expired or already been used. Please request a new one.");
        }
      }
    })();
  }, [router]);

  if (error) {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <div className="rounded-lg border border-line bg-surface p-6 text-center shadow-sm sm:p-8">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-warning-soft text-warning">
            <Clock className="size-7" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-display-md font-medium text-fg">This link has expired</h1>
          <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
            Sign-in links work once and expire after a short time. Request a new one and it will arrive in a minute.
          </p>
          <Button href="/patient/login" className="mt-6" block>
            Send a new sign-in link
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4" role="status">
      <div className="text-center">
        <div className="mx-auto size-10 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" />
        <p className="mt-4 text-sm text-fg-muted">Signing you in…</p>
      </div>
    </div>
  );
}
