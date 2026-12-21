"use client";

import { useState } from "react";
import { CheckCircle2, ChevronDown, UserRoundCheck } from "lucide-react";
import { Button, Input } from "@/components/ds";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import type { Details } from "./profile";

type Props = {
  state: Details["linkState"];
  email: string;
  onChange: () => Promise<void>;
  checkout?: boolean;
  reports?: boolean;
  editing?: boolean;
};
export function VerifyProfile({ state, email, onChange, checkout, reports, editing }: Props) {
  const [open, expand] = useState(false);
  const [method, choose] = useState<"receipt" | "staff">(state === "unlinked" ? "staff" : "receipt");
  const [proof, enter] = useState("");
  const [mobile, phone] = useState("");
  const [busy, wait] = useState(false);
  const [error, say] = useState("");
  const linked = state === "linked";
  const paused = state === "disconnected";
  const receipt = method === "receipt";
  const valid = receipt
    ? proof.trim().length >= 6 && isValidIndianMobile(mobile)
    : /^[0-9A-F]{12}$/i.test(proof.replace(/[ -]/g, ""));

  async function submit() {
    if (busy || editing || (!linked && !paused && !valid)) return;
    wait(true);
    say("");
    try {
      const { data, error } = await db.rpc(
        "nova_my_profile",
        linked
          ? { operation: "disconnect" }
          : paused
            ? { operation: "resume" }
            : {
                operation: method,
                proof: proof.trim(),
                mobile: receipt ? normalizeIndianMobile(mobile) : null,
              },
      );
      if (error || !data) throw Error();
      if (["linked", "unlinked", "already_linked", "disconnected", "ambiguous"].includes(data.state)) {
        enter("");
        phone("");
        expand(false);
        await onChange();
      } else if (data.state === "limited") {
        say(reports ? "Too many attempts. Try again in 15 minutes." : "Too many attempts. Try again in 15 minutes or continue by entering your details.");
      } else if (data.state === "conflict") {
        say("Your saved profile differs from this record. Check your profile or ask the lab for help.");
      } else {
        say(
          receipt
            ? "We couldn’t verify these details. Check your report number, mobile and sign-in email, or use a lab code."
            : "We couldn’t verify that code. Check your sign-in email or ask the lab for a new code.",
        );
      }
    } catch {
      say("Couldn’t refresh your details. Check your connection and reload this page.");
    } finally {
      wait(false);
    }
  }
  if (state === "unverified")
    return <p className="mb-4 text-sm">Verify your sign-in email to use your lab details.</p>;
  if (state === "error")
    return (
      <p role="status" className="mb-4 text-sm">
        Lab details couldn’t load. Refresh to retry or enter your details below.
      </p>
    );
  if (paused)
    return checkout ? null : (
      <button
        type="button"
        className="mb-4 text-accent underline"
        disabled={editing || busy}
        onClick={submit}
      >
        Resume lab autofill
      </button>
    );
  if (state === "unlinked" && checkout) return null;
  if (linked && checkout)
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <CheckCircle2 size={18} aria-hidden />
        Using your verified lab details. Check the fields below.
      </p>
    );
  return (
    <div className={"rounded-xl border border-line px-4 py-2 " + (checkout ? "" : "mb-5")}>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-accent"
        disabled={busy}
        aria-expanded={open}
        onClick={() => {
          expand(!open);
          say("");
          enter("");
          phone("");
        }}
      >
        {linked ? <CheckCircle2 size={18} aria-hidden /> : <UserRoundCheck size={18} aria-hidden />}
        <span className="flex-1">
          {linked
            ? "Verified lab record"
            : state === "reverify"
              ? "Verify your lab record again"
              : state === "unlinked"
                ? "Have a lab code?"
                : "Verify which lab record is yours"}
        </span>
        <ChevronDown className={open ? "rotate-180" : ""} size={18} aria-hidden />
      </button>
      {open && (
        <div className="grid min-w-0 gap-3 pb-2 pt-1 text-sm">
          {editing ? (
            <p>Save your profile edits first.</p>
          ) : linked ? (
            <>
              <p>
                Your lab record fills missing details in your profile and when you select Me. Disconnecting
                keeps details you saved yourself. Some earlier reports may require verification again.
              </p>
              <Button type="button" variant="secondary" size="sm" loading={busy} onClick={submit}>
                Disconnect lab record
              </Button>
            </>
          ) : (
            <>
              <p className="wrap-anywhere">
                {state === "ambiguous" && "More than one record or conflicting details need checking. "}Verify
                your own record for {email}. We’ll show matching reports and fill missing profile and booking
                details. Your saved edits take priority.
              </p>
              <div className="choices">
                {(["receipt", "staff"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={busy}
                    aria-pressed={method === m}
                    onClick={() => {
                      choose(m);
                      enter("");
                      phone("");
                      say("");
                    }}
                  >
                    {m === "receipt" ? "Report number" : "Lab code"}
                  </button>
                ))}
              </div>
              {receipt ? (
                <p>
                  Use a report issued to your sign-in email. For a shared email or a different address, ask
                  staff for a lab code.
                </p>
              ) : (
                <p>
                  Ask Nova staff to verify your identity and issue a 10-minute profile code for this sign-in
                  email.
                </p>
              )}
              <label className="grid gap-1">
                {receipt ? "Your report number" : "Profile code"}
                <Input
                  value={proof}
                  maxLength={receipt ? 100 : 16}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => enter(e.target.value)}
                />
              </label>
              {receipt && (
                <label className="grid gap-1">
                  Mobile number on the report
                  <Input
                    value={mobile}
                    inputMode="tel"
                    maxLength={20}
                    disabled={busy}
                    autoComplete="off"
                    onChange={(e) => phone(e.target.value)}
                  />
                </label>
              )}
              <Button type="button" disabled={!valid} loading={busy} onClick={submit}>
                {reports ? "Verify and show my reports" : "Verify and fill my details"}
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="py-2 text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
