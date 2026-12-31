"use client";

/**
 * Opened from an invite or password-reset email: the person enters their new
 * password twice. The one-time link is checked only when they submit (so an
 * email scanner that opens the link can't use it up), then the password is
 * saved and they go straight into the staff workspace.
 */

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import type { EmailOtpType } from "@supabase/supabase-js";
import { Eye, EyeOff } from "lucide-react";
import { Alert, Button, Field, Input, Skeleton } from "@/components/ds";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";

const TYPES: EmailOtpType[] = ["invite", "recovery", "magiclink", "email", "signup"];

function AcceptInner() {
  const router = useRouter();
  const params = useSearchParams();
  const tokenHash = params.get("token_hash") ?? "";
  const rawType = params.get("type") ?? "invite";
  const type = (TYPES.includes(rawType as EmailOtpType) ? rawType : "invite") as EmailOtpType;
  const isReset = type === "recovery";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [linkDead, setLinkDead] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setLoading(true);
    try {
      if (!verified) {
        const { error: otpError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
        if (otpError) {
          setLinkDead(true);
          return;
        }
        setVerified(true);
        // The link has been used; keep it out of the address bar and history.
        window.history.replaceState(null, "", "/admin/accept-invite/");
      }
      const { error: pwError } = await supabase.auth.updateUser({ password });
      if (pwError) {
        setError(/different from the old/i.test(pwError.message) ? "Choose a password you haven't used before." : pwError.message || "Your password couldn't be saved. Please try again.");
        return;
      }
      router.replace("/admin/dashboard/");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Image src="/images/nova-logo-cropped.webp" alt="Nova Diagnostics" width={800} height={353} sizes="160px" className="h-auto w-40 mix-blend-multiply" priority unoptimized />
          <h1 className="mt-6 text-xl font-semibold text-fg">{isReset ? "Set a new password" : "Welcome to Nova Diagnostics"}</h1>
          <p className="mt-1 text-sm text-fg-subtle">{isReset ? "Choose a new password for the staff workspace." : "Set a password to finish setting up your staff account."}</p>
        </div>

        {!tokenHash || linkDead ? (
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-6 shadow-sm">
            <Alert tone="warning" title={linkDead ? "This link has expired or was already used" : "This link is incomplete"}>
              Ask an admin to send you a new {isReset ? "password reset" : "invite"} from the Users screen.
            </Alert>
            <Button href="/admin/login/" variant="secondary" block>
              Go to sign in
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm">
            <Field id="new-password" label="New password" hint="At least 8 characters.">
              <div className="relative">
                <Input
                  id="new-password"
                  type={show ? "text" : "password"}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-11"
                  autoComplete="new-password"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? "Hide passwords" : "Show passwords"}
                  className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-sm text-fg-subtle hover:text-fg"
                >
                  {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                </button>
              </div>
            </Field>
            <Field id="confirm-password" label="Confirm new password">
              <Input id="confirm-password" type={show ? "text" : "password"} required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </Field>

            {error ? <Alert tone="danger">{error}</Alert> : null}

            <Button type="submit" size="lg" block loading={loading}>
              {isReset ? "Save new password" : "Set password and sign in"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-24 h-80 w-full max-w-sm" />}>
      <AcceptInner />
    </Suspense>
  );
}
