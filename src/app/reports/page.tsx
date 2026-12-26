"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ReportPdfButton } from "@/components/patient/ReportPdfButton";
import { Search } from "lucide-react";
import { Alert, Button, Field, Input, describedBy } from "@/components/ds";
import { PatientHelp } from "@/components/patient/PatientShell";
import { ReportCard } from "@/components/patient/ReportCard";
import { isValidIndianMobile, normalizeIndianMobile } from "@/lib/utils";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

interface ReportResult {
  reportNumber: string;
  patientName: string;
  testName: string;
  reportDate: string;
  signedUrl: string;
}

type Key = "reportNumber" | "mobile";

export default function ReportLookupPage() {
  const [reportNumber, setReportNumber] = useState("");
  const [mobile, setMobile] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReportResult | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const number = reportNumber.trim().toUpperCase().replace(/\s+/g, "");
    const found: Partial<Record<Key, string>> = {};
    if (number.length < 6) found.reportNumber = "Enter the report number exactly as it appears, e.g. NOVA-2026-AB12CD.";
    if (!isValidIndianMobile(mobile)) found.mobile = "Enter the 10-digit mobile number you gave the lab.";
    setErrors(found);
    if (found.reportNumber) return document.getElementById("lookup-number")?.focus();
    if (found.mobile) return document.getElementById("lookup-mobile")?.focus();

    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/fallback-report-lookup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
        body: JSON.stringify({ reportNumber: number, mobile: normalizeIndianMobile(mobile) }),
      });
      const json = await res.json().catch(() => ({ error: "server_error" }));
      if (json.error === "revoked") setError("This report's link has been turned off. Contact the lab and we'll send you a new one.");
      else if (json.error === "expired") setError("This report's link has expired. Contact the lab and we'll send you a new one.");
      else if (json.error) setError("We couldn't find a report with that number and mobile. Check both and try again, or contact the lab.");
      else setResult(json as ReportResult);
    } catch {
      setError("We couldn't connect just now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={result ? "mx-auto flex w-full max-w-md flex-col gap-8 px-4 py-12 sm:py-16" : "nova-lookup"}>
      {result ? (
        <>
          <ReportCard title="Report found" patientName={result.patientName} testName={result.testName} reportNumber={result.reportNumber} reportDate={result.reportDate}>
            <ReportPdfButton block size="lg" reportNumber={result.reportNumber} getUrl={async () => result.signedUrl} />
            <p className="mt-3 text-center text-sm text-fg-subtle">This download link works for 8 minutes.</p>
          </ReportCard>
          <Button
            variant="secondary"
            block
            onClick={() => {
              setResult(null);
              setReportNumber("");
            }}
          >
            Find another report
          </Button>
        </>
      ) : (
        <>
          <div className="text-center">
            <h1 className="font-display text-display-lg font-medium text-fg">Find my report</h1>
            <p className="mt-3 text-[0.9375rem] leading-7 text-fg-muted">
              Enter the report number from your receipt or message, and the mobile number you gave the lab.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">
            <Field id="lookup-number" label="Report number" error={errors.reportNumber}>
              <Input
                id="lookup-number"
                value={reportNumber}
                onChange={(e) => {
                  setReportNumber(e.target.value.toUpperCase());
                  setErrors((x) => ({ ...x, reportNumber: undefined }));
                }}
                placeholder="NOVA-2026-AB12CD"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="font-mono uppercase"
                aria-invalid={errors.reportNumber ? true : undefined}
                aria-describedby={describedBy("lookup-number", { error: errors.reportNumber })}
              />
            </Field>
            <Field id="lookup-mobile" label="Mobile number" error={errors.mobile}>
              <Input
                id="lookup-mobile"
                value={mobile}
                onChange={(e) => {
                  setMobile(e.target.value);
                  setErrors((x) => ({ ...x, mobile: undefined }));
                }}
                placeholder="98765 43210"
                inputMode="tel"
                autoComplete="tel-national"
                aria-invalid={errors.mobile ? true : undefined}
                aria-describedby={describedBy("lookup-mobile", { error: errors.mobile })}
              />
            </Field>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button type="submit" size="lg" block loading={loading} icon={<Search />}>
              {loading ? "Searching…" : "Find report"}
            </Button>
          </form>

          <p className="text-center text-sm text-fg-subtle">
            Got a link from the lab on WhatsApp or email? Just open that link, it&apos;s quicker.
          </p>
        </>
      )}

      <PatientHelp />

      <p className="text-center text-sm text-fg-subtle">
        Want all your reports in one place?{" "}
        <Link href="/patient/login" className="font-semibold text-accent underline-offset-4 hover:underline">
          Sign in
        </Link>{" "}
        or{" "}
        <Link href="/patient/register" className="font-semibold text-accent underline-offset-4 hover:underline">
          create an account
        </Link>
      </p>
    </div>
  );
}
