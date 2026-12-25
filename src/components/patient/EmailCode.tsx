"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { Alert, Button, Field, Input, describedBy } from "@/components/ds";
import { patientSupabase as supabase } from "@/lib/supabase/patientClient";

/** Shown after we email a code: type it here, or open the link in the same email. */
export function EmailCode({ email, title, action, send, onVerified, onBack }: {
  email: string;
  title: string;
  action: string;
  /** Emails another code. Returns what went wrong, or "" when it was sent. */
  send: () => Promise<string>;
  onVerified: () => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(30);
  const [note, setNote] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setWait((n) => n - 1), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const verify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (code.length < 6) {
      setError("Enter the code from the email.");
      document.getElementById("patient-code")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    setNote(null);
    const failed = await supabase.auth.verifyOtp({ email, token: code, type: "email" }).then((r) => r.error, (e: Error) => e);
    setBusy(false);
    if (failed) {
      setError("That code is wrong or has expired. Check the latest email, or send a new one.");
      document.getElementById("patient-code")?.focus();
      return;
    }
    onVerified();
  };
  const again = async () => {
    setWait(30);
    setCode("");
    setError("");
    const problem = await send();
    setNote(problem ? { tone: "danger", text: problem } : { tone: "info", text: "We sent a new code. Only the newest one works." });
  };

  return (
    <div>
      <span className="grid size-12 place-items-center rounded-full bg-teal-50 text-accent">
        <Mail className="size-6" aria-hidden="true" />
      </span>
      <div role="status">
        <h1 className="mt-5 font-display text-display-md font-medium text-fg">{title}</h1>
        <p className="mt-2 text-[0.9375rem] leading-7 text-fg-muted">
          We sent a code to <b className="break-all font-semibold text-fg">{email}</b>. Type it here, or open the link in the same email on this device.
        </p>
      </div>
      <form onSubmit={(e) => void verify(e)} noValidate className="mt-6 flex flex-col gap-3">
        <Field id="patient-code" label="Code from the email" error={error || undefined}>
          <Input
            id="patient-code"
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={10}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, ""));
              setError("");
            }}
            placeholder="123456"
            className="tabular text-center text-xl tracking-[0.45em]"
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy("patient-code", { error })}
          />
        </Field>
        <Button type="submit" size="lg" block loading={busy}>
          {busy ? "Checking…" : action}
        </Button>
      </form>
      {note ? <Alert tone={note.tone} className="mt-4">{note.text}</Alert> : null}
      <p className="mt-5 text-sm text-fg-muted">Not there after a minute? Check spam or junk.</p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-accent">
        <button type="button" disabled={waiting} onClick={() => void again()} className="min-h-11 underline-offset-4 hover:underline disabled:font-normal disabled:text-fg-subtle disabled:no-underline">
          {waiting ? `Send a new code in ${wait}s` : "Send a new code"}
        </button>
        <button type="button" onClick={onBack} className="min-h-11 underline-offset-4 hover:underline">
          Use a different email
        </button>
      </div>
    </div>
  );
}
