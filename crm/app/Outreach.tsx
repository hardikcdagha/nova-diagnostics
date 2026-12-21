import Select from "./Select";
import { useState } from "react";
import { db, org, type Item } from "./model";

async function send(path: string, body: unknown) {
  const {
    data: { session },
  } = await db.auth.getSession();
  if (!session) throw Error("Sign in again.");
  const res = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("Unavailable");
  return res.json();
}
export function Assistant({ apply }: { apply: (body: string) => void }) {
  const [intent, choose] = useState("followup"),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function draft() {
    wait(true);
    fail("");
    try {
      const result = await send("/api/assistant", { intent });
      if (!result.draft) throw Error();
      apply(result.draft);
    } catch {
      fail("AI unavailable. You can still write the message manually.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p>
        AI drafts use only the selected template. Review all placeholders before
        sending.
      </p>
      <div className="tools">
        <Select
          aria-label="Draft topic"
          value={intent}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="followup">Quote follow-up</option>
          <option value="appointment">Appointment</option>
          <option value="feedback">Feedback</option>
          <option value="renewal">Renewal</option>
        </Select>
        <button type="button" disabled={busy} onClick={draft}>
          {busy ? "Writing…" : "Generate AI draft"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Delivery({
  r,
  saved,
  dirty,
}: {
  r: Item;
  saved: () => void;
  dirty: boolean;
}) {
  const [busy, wait] = useState(false),
    [message, notify] = useState("");
  const campaign = r.kind === "campaigns";
  async function deliver() {
    if (busy || dirty) return;
    if (
      !campaign &&
      !confirm(
        "Send the saved email to " +
          r.details.Email +
          " now? Check the recipient and message before proceeding.",
      )
    )
      return;
    wait(true);
    if (campaign) {
      const { data, error } = await db.rpc("crm_prepare_campaign", {
        org,
        campaign: r.id,
      });
      notify(
        error
          ? "Requires manager approval, Email channel, body and an audience matching a contact segment."
          : data +
              " new drafts in Communications. Each recipient requires explicit marketing consent and individual review.",
      );
      wait(false);
      return;
    }
    const { data, error } = await db.rpc("crm_claim_email", {
      draft_id: r.id,
      expected: r.updated_at,
    });
    if (error || !data) {
      notify(
        error?.message.startsWith("Campaign paused.")
          ? error.message
          : "Could not reserve this draft. Check the current status, approval and consent.",
      );
      wait(false);
      return;
    }
    let accepted = false;
    try {
      accepted =
        (await send("/functions/v1/send-staff-email", data)).success === true;
    } catch {}
    const result = await db
      .from("crm_records")
      .update({
        stage: accepted ? "Logged" : "Follow-up",
        details: {
          ...r.details,
          Outcome: accepted
            ? "Email accepted by provider"
            : "Delivery unconfirmed. Check before retrying.",
        },
      })
      .eq("workspace", org)
      .eq("id", r.id)
      .eq("stage", "Sending")
      .select("id")
      .single();
    if (accepted && !result.error) {
      alert("Email accepted by provider.");
      saved();
      return;
    }
    notify(
      accepted
        ? "Provider accepted the email, but logging failed. Do not resend."
        : "Delivery unconfirmed. Check the provider before retrying.",
    );
  }
  if (
    r.archived ||
    r.details.Channel !== "Email" ||
    (campaign
      ? !["Approved", "Running"].includes(r.stage)
      : r.stage !== "Draft")
  )
    return null;
  return (
    <div className="tools">
      <button className="primary" disabled={busy || dirty} onClick={deliver}>
        {campaign ? "Prepare consented drafts" : "Send saved email"}
      </button>
      {dirty && <p>Save your changes before continuing.</p>}
      <p role="status">{message}</p>
    </div>
  );
}
