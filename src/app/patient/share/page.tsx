"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Card } from "@/components/ds";
import { patientSupabase as db } from "@/lib/supabase/patientClient";

type Decision = {
  state: "loading" | "pending" | "approved" | "removed" | "invalid" | "failed";
  requester?: string;
};

export default function ReviewSharing() {
  const [{ state, requester }, setDecision] = useState<Decision>({ state: "loading" });
  const reviewed = useRef("");
  const [busy, setBusy] = useState(false);

  const act = useCallback(async (op: "review" | "approve" | "revoke") => {
    const token = window.location.hash.slice(1);
    if (op !== "review" && token !== reviewed.current) return setDecision({ state: "invalid" });
    if (op === "review") {
      reviewed.current = "";
      setDecision({ state: "loading" });
    }
    if (!/^[a-f0-9]{64}$/.test(token)) return setDecision({ state: "invalid" });
    setBusy(true);
    try {
      const { data, error } = await db.functions.invoke("family-report-access", { body: { op, token } });
      if (error || !data?.state) throw new Error();
      if (token !== window.location.hash.slice(1)) return;
      if (op === "review") reviewed.current = token;
      setDecision(data);
    } catch {
      setDecision({ state: "failed" });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const review = () => {
      void act("review");
    };
    void Promise.resolve().then(review);
    window.addEventListener("hashchange", review);
    return () => window.removeEventListener("hashchange", review);
  }, [act]);

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-12">
      <Card className="flex flex-col gap-5">
        <h1 className="text-2xl font-semibold text-fg">
          {state === "approved" ? "Report sharing is on" : "Family report access"}
        </h1>
        <div aria-live="polite">
          {state === "loading" && <p>Checking the link…</p>}
          {state === "removed" && (
            <p>This sharing link is closed. It no longer gives access to your reports.</p>
          )}
          {state === "invalid" && (
            <p>
              This link is invalid, expired or cancelled. Ask your family member to send a new request if you
              want to share.
            </p>
          )}
          {state === "failed" && (
            <Alert tone="warning">We couldn’t check your sharing status. Please try again.</Alert>
          )}
          {(state === "pending" || state === "approved") && (
            <div className="flex flex-col gap-3 text-fg-muted">
              <p>
                <strong className="break-all text-fg">{requester}</strong>{" "}
                {state === "pending" ? "would like to see" : "can see"} your past and future released Nova
                reports, including results, trends and downloadable PDFs.
              </p>
              <p>
                Sharing continues until either of you removes access. Keep this email to stop sharing from
                this link at any time. Files already downloaded cannot be recalled.
              </p>
              {state === "pending" && (
                <p>Only approve if you recognise the account and want to share your reports.</p>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {state === "pending" && (
            <Button disabled={busy} onClick={() => void act("approve")}>
              Approve sharing
            </Button>
          )}
          {(state === "pending" || state === "approved") && (
            <Button variant="secondary" disabled={busy} onClick={() => void act("revoke")}>
              {state === "pending" ? "Decline" : "Stop sharing"}
            </Button>
          )}
          {state === "failed" && (
            <Button disabled={busy} onClick={() => void act("review")}>
              Try again
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
