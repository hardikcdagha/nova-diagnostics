"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, MessageCircle, Smartphone } from "lucide-react";
import { Alert, Button, Card, Field, Input, buttonClasses, describedBy, useFeedback } from "@/components/ds";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { getWhatsappUrl, isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";
import { siteConfig } from "@/config/site";
import type { PatientUser } from "./usePatientSession";

type Answer = { state: string; mobile?: string | null; asked?: string | null; whatsapp?: boolean; message?: string; others?: number; reports?: { state: string; others?: number } };
async function ask(body: Record<string, string>): Promise<Answer | null> {
  const { data, error } = await db.functions.invoke("nova-mobile", { body }).catch(() => ({ data: null, error: true }));
  return error || !data?.state || data.state === "failed" ? null : data;
}
const pretty = (n: string) => `+91 ${n.slice(0, 5)} ${n.slice(5)}`;

/** What to say once the number is proved but no report could be linked by itself. */
function Outcome({ state, others }: { state: string; others: number }) {
  if (state === "linked" || state === "already_linked") return null;
  const text =
    state === "ask_lab" ? "Your number is verified, but more than one lab record could be yours. Ask the lab for a code to pick the right one."
    : state === "name_needed" ? "Your number is verified. Add your full name in your profile, then check again."
    : state === "limited" ? "Too many checks. Please try again in 15 minutes."
    : "Your number is verified, but no report under it matches your name, sex and date of birth. Check those in your profile, or ask the lab.";
  return (
    <Alert tone="info">
      {text}
      {others > 0 ? <> Other people&apos;s reports use this number too. You can ask for access under <Link href="/patient/family/" className="font-semibold text-accent underline">Family</Link>.</> : null}
    </Alert>
  );
}

/**
 * Proves a mobile number over WhatsApp, so reports saved under it can show.
 * A number that was only typed never shows anything.
 */
export function MobileCheck({ user, onChange, prompt }: { user: PatientUser; onChange: () => Promise<void>; prompt?: boolean }) {
  const { toast, confirm } = useFeedback();
  const [now, setNow] = useState<Answer | null>(null);
  const [mobile, setMobile] = useState(user.phone);
  const [message, setMessage] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [outcome, setOutcome] = useState<{ state: string; others: number } | null>(null);

  const load = useCallback(async () => {
    const answer = await ask({ op: "status" });
    setNow(answer);
    if (answer?.asked) setMobile(answer.asked);
  }, []);
  useEffect(() => void Promise.resolve().then(load), [load]);

  // Until the lab turns this on, or if it can't be reached, there is nothing to offer.
  if (!now || (prompt && !outcome && (now.mobile || !now.whatsapp))) return null;

  const settle = async (reports: { state: string; others?: number }) => {
    setOutcome({ state: reports.state, others: reports.others ?? 0 });
    await onChange();
  };
  const start = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!isValidIndianMobile(mobile)) {
      setError("Enter a 10-digit Indian mobile number.");
      document.getElementById("mobile-check")?.focus();
      return;
    }
    setBusy("start");
    setError("");
    const answer = await ask({ op: "start", mobile: normalizeIndianMobile(mobile) });
    setBusy("");
    if (answer?.state === "waiting" && answer.message) {
      setMessage(answer.message);
      setCode("");
      setNow({ ...now, state: "waiting", asked: normalizeIndianMobile(mobile) });
    } else if (answer?.state === "confirmed") await load();
    else setError(
      answer?.state === "limited" ? "Too many tries. Please wait an hour, or ask the lab for a code."
      : answer?.state === "unavailable" ? "WhatsApp checks are off right now. Try later, or ask the lab for a code."
      : "We couldn't start the check. Please try again.");
  };
  const finish = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (code.length !== 6) return setError("Enter the 6-digit code from WhatsApp.");
    setBusy("finish");
    setError("");
    const answer = await ask({ op: "finish", code });
    setBusy("");
    if (answer?.state === "confirmed") {
      setMessage("");
      setNow({ ...now, state: "idle", mobile: now.asked });
      const reports = answer.reports ?? { state: "no_match" };
      toast({ tone: "success", title: "Mobile number verified", description: reports.state === "linked" ? "Your reports are in your account." : undefined });
      await settle(reports);
    } else setError(
      answer?.state === "wrong" ? "That code isn't right. Check the latest WhatsApp message."
      : answer?.state === "limited" ? "Too many wrong codes. Start again to get a new one."
      : answer?.state === "expired" ? "There's no code for this number yet, or it has expired. Send the message first, or start again."
      : "We couldn't check the code. Please try again.");
  };
  const recheck = async () => {
    setBusy("link");
    const answer = await ask({ op: "link" });
    setBusy("");
    if (answer) {
      if (answer.state === "linked") toast({ tone: "success", title: "Your reports are in your account" });
      await settle(answer);
    }
    else toast({ tone: "danger", title: "Couldn't check just now", description: "Please try again." });
  };
  const remove = async () => {
    if (!await confirm({ title: "Remove this number?", description: "Reports that show only because of this number will disappear from your account. The lab keeps them.", confirmLabel: "Remove number" })) return;
    setBusy("remove");
    const answer = await ask({ op: "remove" });
    setBusy("");
    if (answer?.state !== "removed") return void toast({ tone: "danger", title: "Couldn't remove the number", description: "Please try again." });
    setOutcome(null);
    await Promise.all([load(), onChange()]);
  };

  const coded = now.state === "code" || Boolean(message);
  return (
    <Card id="mobile">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-teal-50 text-accent" aria-hidden="true"><Smartphone className="size-4" /></span>
        <div className="min-w-0">
          <h2 className="font-semibold text-fg">{prompt && !now.mobile ? "Gave the lab your mobile number?" : "Mobile number for reports"}</h2>
          <p className="mt-0.5 text-sm text-fg-subtle">
            {now.mobile ? "Reports the lab saved under this number and your name show in your account." : "Verify it on WhatsApp to see reports saved under it. We don't show them for a number that isn't verified."}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-4">
        {now.mobile ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-2 font-medium text-fg"><CheckCircle2 className="size-4 text-accent" aria-hidden />{pretty(now.mobile)} <span className="text-sm font-normal text-fg-subtle">Verified</span></p>
              <div className="flex flex-wrap gap-2">
                {user.linkState !== "linked" ? <Button size="sm" variant="secondary" loading={busy === "link"} onClick={() => void recheck()}>Check for reports</Button> : null}
                <Button size="sm" variant="ghost" loading={busy === "remove"} onClick={() => void remove()}>Remove</Button>
              </div>
            </div>
            {outcome ? <Outcome {...outcome} /> : null}
          </>
        ) : coded ? (
          <form onSubmit={(e) => void finish(e)} noValidate className="flex flex-col gap-4">
            {message ? (
              <div className="flex flex-col gap-3 text-sm">
                <p>1. From <b>{pretty(now.asked ?? "")}</b>, send us this ready-made message on WhatsApp.</p>
                <a href={getWhatsappUrl(message)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ className: "self-start" })}><MessageCircle className="size-4" aria-hidden />Open WhatsApp</a>
                <p className="text-fg-subtle">WhatsApp on another phone? Send <b className="select-all whitespace-nowrap text-fg">{message.split(" ").at(-1)}</b> to {siteConfig.displayWhatsapp}.</p>
                <p>2. We reply with a 6-digit code. Type it here. Don&apos;t share it with anyone.</p>
              </div>
            ) : <p className="text-sm">We sent a 6-digit code to {pretty(now.asked ?? "")} on WhatsApp.</p>}
            <Field id="mobile-code" label="Code from WhatsApp" error={error || undefined}>
              <Input id="mobile-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} placeholder="123456"
                onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setError(""); }}
                className="tabular max-w-60 text-center text-xl tracking-[0.35em]" aria-invalid={error ? true : undefined} aria-describedby={describedBy("mobile-code", { error })} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={busy === "finish"}>Verify number</Button>
              <Button type="button" variant="ghost" onClick={() => { setMessage(""); setCode(""); setError(""); setNow({ ...now, state: "idle" }); }}>Start again</Button>
            </div>
          </form>
        ) : !now.whatsapp ? (
          <p className="text-sm">WhatsApp checks are off right now. To see older reports, ask the lab for a code and enter it under &ldquo;Have a lab code?&rdquo;.</p>
        ) : (
          <form onSubmit={(e) => void start(e)} noValidate className="flex flex-col gap-4">
            <Field id="mobile-check" label="Mobile number" error={error || undefined}>
              <Input id="mobile-check" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" className="max-w-80" value={mobile}
                onChange={(e) => { setMobile(e.target.value); setError(""); }} aria-invalid={error ? true : undefined} aria-describedby={describedBy("mobile-check", { error })} />
            </Field>
            <Button type="submit" className="self-start" loading={busy === "start"} icon={busy ? undefined : <MessageCircle />}>Verify on WhatsApp</Button>
          </form>
        )}
      </div>
    </Card>
  );
}
