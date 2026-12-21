"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ds";
import { openReportPdf } from "@/lib/reportPdf";

async function fromAccount(reportNumber: string) {
  const { patientSupabase } = await import("@/lib/supabase/patientClient");
  const {
    data: { session },
  } = await patientSupabase.auth.getSession();
  if (!session) throw new Error("Missing session");
  const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/fallback-report-lookup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ reportNumber, fromAccount: true }),
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw new Error("Unavailable");
  return (await res.json()).signedUrl;
}

type Props = {
  reportNumber: string;
  getUrl?: () => Promise<string>;
  auto?: boolean;
  label?: string;
  size?: "sm" | "lg";
  block?: boolean;
};

export function ReportPdfButton({ reportNumber, getUrl, auto, label = "Download PDF", size, block }: Props) {
  const [phase, setPhase] = useState<"idle" | "loading" | "error">("idle");
  const busy = useRef(false);
  const started = useRef(false);
  async function download(inline: boolean) {
    if (busy.current) return;
    busy.current = true;
    setPhase("loading");
    try {
      await openReportPdf(reportNumber, getUrl ?? (() => fromAccount(reportNumber)), inline);
      setPhase("idle");
    } catch {
      setPhase("error");
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    // Email's direct-download route is already a new page. It has no click
    // activation for a popup. Show the preview here, once, even in Strict Mode.
    if (!auto || started.current) return;
    started.current = true;
    void download(true);
  });
  return (
    <>
      <Button
        variant={size === "sm" ? "secondary" : "accent"}
        size={size}
        block={block}
        icon={<Download />}
        loading={phase === "loading"}
        onClick={() => void download(false)}
      >
        {phase === "loading" ? "Preparing…" : label}
      </Button>
      {phase === "error" && (
        <p role="alert" className="mt-2 text-sm text-danger">
          We couldn’t open the PDF. Please try again or request a fresh link.
        </p>
      )}
    </>
  );
}
