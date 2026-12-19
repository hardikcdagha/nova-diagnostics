"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button } from "@/components/ds";
import { forgetFailed, pendingUpdates, retryFailed, runUpdates, UPDATES_QUEUED, type UpdateState } from "@/lib/lab/reportUpdates";

const reports = (n: number) => `${n} report${n === 1 ? "" : "s"}`;

/**
 * On every staff page: brings existing reports up to date after a change in the
 * test master, and carries on with any left over from an earlier page.
 */
export function ReportUpdates() {
  const [s, setS] = useState<UpdateState | null>(null);

  const start = useCallback(() => {
    void runUpdates(setS);
  }, []);

  useEffect(() => {
    const p = pendingUpdates();
    if (p.todo) start();
    else if (p.failed) void Promise.resolve().then(() => setS({ running: false, done: 0, updated: 0, total: 0, failed: p.failed, waiting: [], error: "" }));
    window.addEventListener(UPDATES_QUEUED, start);
    return () => window.removeEventListener(UPDATES_QUEUED, start);
  }, [start]);

  if (!s) return null;
  if (s.running) {
    return (
      <Alert tone="info" title="Updating existing reports" className="mb-6">
        {s.total ? `${s.done} of ${s.total} done. ` : ""}You can keep working. If you close the browser, it carries on the next time a staff page is open here.
      </Alert>
    );
  }
  const left = pendingUpdates();
  const stuck = left.todo + left.failed;
  const dismiss = () => {
    if (!left.todo) forgetFailed();
    setS(null);
  };
  return (
    <Alert
      tone={stuck || s.waiting.length ? "warning" : "success"}
      title={stuck ? "Some existing reports aren't updated yet" : s.waiting.length ? "Some reports were left as they were" : "Existing reports are up to date"}
      className="mb-6"
      onDismiss={dismiss}
      action={
        stuck ? (
          <Button size="sm" variant="secondary" onClick={retryFailed}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {s.updated ? <p>{reports(s.updated)} updated. Patients&apos; links stay the same.</p> : null}
      {left.failed ? <p>{reports(left.failed)} couldn&apos;t be updated and still show{left.failed === 1 ? "s" : ""} the old version.</p> : null}
      {s.error && stuck ? <p>{s.error}</p> : null}
      {s.waiting.length ? <p>These orders have a correction that is saved but not published: {s.waiting.join(", ")}. Publish them to update their reports.</p> : null}
    </Alert>
  );
}
