"use client";
import { useEffect, useState } from "react";
import { UserRoundCheck } from "lucide-react";
import { Button, Input } from "@/components/ds";
import { staffSupabase as db } from "@/lib/supabase/staffClient";

type Source = { id: string; kind: "record" | "visit" | "report"; name: string; email: string | null };
export function ProfileCode({ source }: { source: Source }) {
  const [open, expand] = useState(false);
  const [email, setEmail] = useState(source.email || "");
  const [checked, confirm] = useState(false);
  const [busy, wait] = useState(false);
  const [code, show] = useState("");
  const [error, say] = useState("");
  useEffect(() => {
    if (!code) return;
    const timer = setTimeout(() => {
      show("");
      confirm(false);
      say("This code has expired.");
    }, 600000);
    return () => clearTimeout(timer);
  }, [code]);
  async function issue() {
    if (!checked || busy) return;
    wait(true);
    say("");
    show("");
    try {
      const { data, error } = await db.rpc("nova_issue_profile_code", {
        kind: source.kind,
        row_key: source.id,
        account_email: email.trim(),
        expected_name: source.name,
      });
      if (error || typeof data !== "string") throw Error();
      show(data);
      confirm(false);
    } catch {
      say("Couldn’t issue a code. Check the email and refresh the patient record.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="mt-3 border-t border-line pt-2 text-sm">
      <button
        type="button"
        disabled={busy}
        aria-expanded={open}
        className="flex min-h-11 items-center gap-2 font-semibold text-accent"
        onClick={() => {
          expand(!open);
          show("");
          say("");
          confirm(false);
        }}
      >
        <UserRoundCheck aria-hidden size={17} />
        {open ? "Close profile verification" : "Verify patient account"}
      </button>
      {open && (
        <div className="grid max-w-xl gap-3 py-2">
          {code ? (
            <div role="status" className="grid gap-2">
              <p>
                Give this code only to {source.name} for {email}. It expires in 10 minutes and works once.
              </p>
              <strong className="font-mono text-xl tracking-wider">{code.match(/.{1,4}/g)?.join(" ")}</strong>
              <p>
                Ask the patient to open Edit profile or Me at checkout, choose Use my lab details, then Lab
                code.
              </p>
            </div>
          ) : (
            <>
              <p>
                Check the patient’s identity and confirm this is their own record. The code lets them use
                these details for their profile and bookings.
              </p>
              <label className="grid gap-1">
                Patient’s sign-in email
                <Input
                  type="email"
                  autoComplete="off"
                  maxLength={254}
                  value={email}
                  disabled={busy}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    confirm(false);
                  }}
                />
              </label>
              <label className="flex items-start gap-2">
                <input
                  className="mt-1 size-4 shrink-0"
                  type="checkbox"
                  checked={checked}
                  disabled={busy}
                  onChange={(e) => confirm(e.target.checked)}
                />
                <span>I verified {source.name} and the sign-in email directly with the patient.</span>
              </label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={busy}
                disabled={!checked || !/^\S+@\S+\.\S+$/.test(email.trim())}
                onClick={issue}
              >
                Issue profile code
              </Button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
