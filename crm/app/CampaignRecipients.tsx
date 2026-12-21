import { useEffect, useRef, useState } from "react";
import { RefreshCw, X, RotateCcw } from "lucide-react";
import { db } from "./model";
import Select from "./Select";
import { formatTime, type Job } from "./campaignTiming";

const labels = {
  accepted: "Sent",
  delivered: "Delivered",
  read: "Read",
  opened: "Opened",
  bounced: "Bounced",
  undelivered: "Undelivered",
  pending: "Pending",
  failed: "Failed",
  sending: "Sending",
  unknown: "Unconfirmed",
  skipped: "Skipped",
  cancelled: "Cancelled",
};
type Recipient = {
  id: string;
  name: string;
  contact: string;
  state: keyof typeof labels;
  delivered?: string | null;
  engaged?: string | null;
  bounced?: string | null;
  undelivered?: string | null;
  checked?: string | null;
  check_failed?: boolean;
  revision: number;
  attempted: string | null;
  resolved: string | null;
  reason: string | null;
  blocked: string | null;
  history: {
    attempted: string | null;
    reason: string | null;
    requested: string;
  }[];
};
const eligible = (r: Recipient) => r.state === "failed" && !r.blocked;
export default function CampaignRecipients({
  job,
  close,
  refresh,
}: {
  job: Job;
  close: () => void;
  refresh: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Recipient[]>(),
    [filter, setFilter] = useState("all"),
    [search, find] = useState(""),
    [notice, tell] = useState(""),
    [busy, lock] = useState(false),
    [version, reload] = useState(0),
    [error, fail] = useState(false);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let live = true;
    async function load() {
      const result = await db.rpc("crm_campaign_recipients", {
        campaign_id: job.id,
      });
      if (!live) return;
      fail(!!result.error);
      setRows(result.error ? undefined : result.data);
    }
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [job.id, version]);
  const mail = job.channel === "Email";
  const engagement = mail ? "opened" : "read";
  function matches(r: Recipient, k: string) {
    if (r.state !== "accepted") return r.state === k;
    if (k === "delivered") return !!r.delivered;
    if (k === "bounced") return !!r.bounced;
    if (k === "undelivered") return !!r.undelivered;
    if (k === engagement) return !!r.engaged;
    return k === "accepted";
  }
  function result(r: Recipient) {
    if (r.state !== "accepted") return labels[r.state];
    if (r.bounced) return "Bounced";
    if (r.undelivered) return "Undelivered";
    if (r.engaged) return labels[engagement];
    return r.delivered ? "Delivered" : "Sent";
  }
  const visible = (rows || []).filter(
    (r) =>
      (filter === "all" || matches(r, filter)) &&
      (r.name + " " + r.contact)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const failed = visible.filter(eligible);
  async function retry(list: Recipient[]) {
    if (
      busy ||
      !list.length ||
      !window.confirm(
        "Queue the original " +
          job.channel +
          " message again for " +
          (list.length === 1
            ? list[0].name + " (" + list[0].contact + ")"
            : list.length + " patients") +
          "? Normal consent checks and sending limits apply.",
      )
    )
      return;
    lock(true);
    const { data, error } = await db.rpc("crm_retry_campaign", {
      campaign_id: job.id,
      failures: list.map(({ id, revision }) => ({ id, revision })),
    });
    if (error)
      tell(
        "Retry could not be confirmed. Check the refreshed status before trying again.",
      );
    else
      tell(
        data +
          " of " +
          list.length +
          " queued for retry." +
          (data < list.length
            ? " Other recipients are no longer eligible."
            : ""),
      );
    reload((v) => v + 1);
    refresh();
    lock(false);
  }
  return (
    <dialog
      ref={modal}
      className="recipientPanel"
      aria-labelledby="recipientTitle"
      onCancel={close}
    >
      <div className="recipientControls">
        <div className="row">
          <span>{job.channel} · Recipients</span>
          <div className="tools">
            <button
              aria-label="Refresh recipients"
              onClick={() => {
                reload((v) => v + 1);
                refresh();
              }}
            >
              <RefreshCw size={17} />
            </button>
            <button aria-label="Close recipients" onClick={close}>
              <X size={20} />
            </button>
          </div>
        </div>
        <h2 id="recipientTitle">{job.subject}</h2>
        <div className="recipientFilters">
          <input
            type="search"
            value={search}
            onChange={(e) => find(e.target.value)}
            placeholder="Search patient names"
            aria-label="Search recipients"
          />
          <Select
            aria-label="Delivery status"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All statuses ({rows?.length ?? 0})</option>
            {Object.entries(labels)
              .filter(([k]) =>
                mail ? k !== "read" : !["opened", "bounced"].includes(k),
              )
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v} ({rows?.filter((r) => matches(r, k)).length ?? 0})
                </option>
              ))}
          </Select>
        </div>
        {rows && (
          <div className="row">
            <span>
              {visible.length} of {rows.length} recipients
            </span>
            {failed.length > 0 && !job.cancelled && (
              <button disabled={busy} onClick={() => retry(failed)}>
                <RotateCcw size={15} />
                Retry failed ({failed.length})
              </button>
            )}
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
      {error ? (
        <p role="alert">Unable to load recipients. Refresh to try again.</p>
      ) : !rows ? (
        <p>Loading recipients…</p>
      ) : (
        <>
          <p>
            Sent includes all provider acceptances. Receipt times show when Nova
            first observed each update.{" "}
            {mail
              ? "Image loading can signal an open even without a human reader. Blocked images can hide opens."
              : "Read status depends on WhatsApp receipts."}{" "}
            Only confirmed send failures can be retried.
          </p>
          {!visible.length && <p>No matching recipients.</p>}
          {visible.map((r) => (
            <section className="recipientItem" key={r.id}>
              <div className="row">
                <h3>{r.name}</h3>
                <strong>{result(r)}</strong>
              </div>
              <p>
                {r.contact}
                {(r.resolved || r.attempted) &&
                  " · " + formatTime((r.resolved || r.attempted)!)}
              </p>
              {r.state === "accepted" && (
                <div className="receiptLog">
                  {r.delivered && <p>Delivered · {formatTime(r.delivered)}</p>}
                  {r.engaged && (
                    <p>
                      {labels[engagement]} · {formatTime(r.engaged)}
                    </p>
                  )}
                  {r.bounced && (
                    <p>
                      Bounced · {formatTime(r.bounced)}. Check the address
                      before sending another email.
                    </p>
                  )}
                  {r.undelivered && (
                    <p>
                      Provider reported a delivery failure ·{" "}
                      {formatTime(r.undelivered)}
                    </p>
                  )}
                  {!r.delivered && !r.bounced && !r.undelivered && (
                    <p>Delivery unconfirmed</p>
                  )}
                  {r.check_failed && <p>Receipt lookup unavailable</p>}
                  {r.checked && (
                    <small>Last check · {formatTime(r.checked)}</small>
                  )}
                </div>
              )}
              {r.reason ? (
                <p>{r.reason}</p>
              ) : r.state === "failed" ? (
                <p>
                  The provider rejected this attempt. No reason was recorded.
                </p>
              ) : r.state === "unknown" ? (
                <p>
                  Acceptance could not be confirmed. Check provider records
                  before resending.
                </p>
              ) : null}
              {r.blocked && <p>Retry unavailable · {r.blocked}</p>}
              <div className="row">
                {r.history.length > 0 && (
                  <details>
                    <summary>Previous failures ({r.history.length})</summary>
                    {r.history.map((h) => (
                      <p key={h.requested}>
                        {h.attempted && formatTime(h.attempted) + " · "}
                        {h.reason || "No reason recorded"}
                        <br />
                        Retry requested {formatTime(h.requested)}
                      </p>
                    ))}
                  </details>
                )}
                {eligible(r) && !job.cancelled && (
                  <button
                    disabled={busy}
                    aria-label={"Retry for " + r.name}
                    onClick={() => retry([r])}
                  >
                    <RotateCcw size={15} /> Retry
                  </button>
                )}
              </div>
            </section>
          ))}
        </>
      )}
    </dialog>
  );
}
