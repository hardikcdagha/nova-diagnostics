"use client";

/**
 * /patient/privacy — what the account holds, a copy of it, and a deletion
 * request. A deletion request goes to the lab's enquiry queue; staff act on it
 * by hand so lab records that must be kept are not lost.
 */

import { useState } from "react";
import Link from "next/link";
import { Download, FileText, Mail, Trash2, UserRound } from "lucide-react";
import { Alert, Button, Card, Field, Input, Skeleton, describedBy, useFeedback } from "@/components/ds";
import { AccountFrame } from "@/components/patient/AccountFrame";
import { usePatientSession, type PatientUser } from "@/components/patient/usePatientSession";
import { patientSupabase } from "@/lib/supabase/patientClient";
import { siteConfig } from "@/config/site";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

export default function PatientPrivacyPage() {
  const { user } = usePatientSession();
  return (
    <AccountFrame user={user} title="Privacy and data" description="What your account holds, and your choices about it.">
      {user ? (
        <>
          <Card>
            <h2 className="font-semibold text-fg">What this account holds</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                { icon: UserRound, title: "Your details", text: "Name, sign-in email and the mobile you added." },
                { icon: FileText, title: "Report list", text: "Reports the lab linked to your email, and when you opened them." },
                { icon: Mail, title: "Sign-in history", text: "When you last signed in, to keep the account secure." },
              ].map(({ icon: Icon, title, text }) => (
                <li key={title} className="rounded-lg border border-line bg-canvas p-4">
                  <Icon className="size-5 text-accent" aria-hidden="true" />
                  <p className="mt-2 font-medium text-fg">{title}</p>
                  <p className="mt-1 text-sm text-fg-subtle">{text}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-fg-muted">
              Read the full{" "}
              <Link href="/privacy-policy/" className="font-semibold text-accent hover:underline">
                privacy policy
              </Link>
              .
            </p>
          </Card>
          <ExportCard user={user} />
          <DeleteCard user={user} />
        </>
      ) : (
        <Skeleton className="h-72 w-full" />
      )}
    </AccountFrame>
  );
}

function ExportCard({ user }: { user: PatientUser }) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    const { data, error } = await patientSupabase
      .from("reports")
      .select("report_number, patient_name, test_name, report_date, download_count, created_at")
      .eq("patient_email", user.email.toLowerCase())
      .eq("status", "ready")
      .order("report_date", { ascending: false });
    setBusy(false);
    if (error) {
      toast({ tone: "danger", title: "Couldn't prepare your copy", description: "Check your connection and try again." });
      return;
    }
    const payload = {
      exported_at: new Date().toISOString(),
      source: "Nova Diagnostics patient account",
      account: { name: user.name || null, email: user.email, mobile: user.phone || null, created_at: user.createdAt, last_sign_in_at: user.lastSignInAt },
      reports: data ?? [],
      note: "Report PDFs are downloaded separately from the Reports page.",
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "nova-diagnostics-my-data.json";
    a.click();
    URL.revokeObjectURL(url);
    toast({ tone: "success", title: "Your copy is downloading" });
  };

  return (
    <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-semibold text-fg">Download a copy</h2>
        <p className="mt-1 text-sm text-fg-subtle">Your account details and report list as a file.</p>
      </div>
      <Button variant="secondary" icon={<Download />} loading={busy} onClick={() => void download()}>
        Download my data
      </Button>
    </Card>
  );
}

function DeleteCard({ user }: { user: PatientUser }) {
  const { confirm } = useFeedback();
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(user.phone);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const send = async () => {
    if (!isValidIndianMobile(mobile)) {
      setError("Enter a 10-digit mobile so the lab can confirm it's you.");
      document.getElementById("pv-mobile")?.focus();
      return;
    }
    const ok = await confirm({
      title: "Ask the lab to delete your account?",
      description: "The lab will confirm by phone before deleting. Test records the lab must keep by law are kept even after the account is closed.",
      confirmLabel: "Send request",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      // Public enquiry insert, the same path as the contact form.
      const { supabase } = await import("@/lib/supabase/client");
      const { error: err } = await supabase.from("contact_enquiries").insert({
        full_name: user.name || user.email,
        mobile: normalizeIndianMobile(mobile),
        email: user.email,
        inquiry_type: "Account deletion request",
        message: `Please delete the patient portal account for ${user.email}. Sent from the account's Privacy and data page.`,
      });
      if (err) throw err;
      setSent(true);
    } catch {
      setError(`We couldn't send the request. Please try again, or call ${siteConfig.displayPhone}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <h2 className="font-semibold text-fg">Delete your account</h2>
      <p className="mt-1 text-sm text-fg-subtle">Closes your sign-in and removes your details from this account.</p>
      {sent ? (
        <Alert tone="success" title="Request sent" className="mt-4">
          The lab will call {normalizeIndianMobile(mobile)} to confirm before deleting.
        </Alert>
      ) : open ? (
        <div className="mt-4 flex flex-col gap-4 rounded-lg border border-danger-line bg-danger-soft/40 p-4">
          <Field id="pv-mobile" label="Mobile for confirmation" error={error || undefined}>
            <Input
              id="pv-mobile"
              inputMode="tel"
              value={mobile}
              onChange={(e) => {
                setMobile(e.target.value);
                setError("");
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy("pv-mobile", { error })}
            />
          </Field>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" icon={<Trash2 />} loading={busy} onClick={() => void send()}>
              Request deletion
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" className="mt-4" onClick={() => setOpen(true)}>
          Request account deletion
        </Button>
      )}
    </Card>
  );
}
