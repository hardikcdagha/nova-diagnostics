import { useState } from "react";
import CampaignRecipients from "./CampaignRecipients";
import { Mail, MessageCircle, ChevronRight } from "lucide-react";
import {
  forecast,
  formatTime,
  remaining,
  type Status,
  type Job,
} from "./campaignTiming";

export default function CampaignProgress({
  status,
  admin,
  review,
  cancel,
  reuse,
  refresh,
}: {
  status: Status;
  admin: boolean;
  review: boolean;
  cancel: (id: string) => void;
  reuse: (job: Job) => void;
  refresh: () => void;
}) {
  const [selected, open] = useState<Job>();
  const timing = {
    Email: forecast(status, "Email"),
    WhatsApp: forecast(status, "WhatsApp"),
  };
  const active = status.items.filter((j) => j.pending + j.sending > 0);
  const previous = status.items.filter((j) => j.pending + j.sending === 0);
  function row(j: Job) {
    const plan = timing[j.channel],
      finish = plan.finishes.get(j.id);
    const done = j.total - j.pending - j.sending;
    const heading = j.cancelled
      ? "Cancelled"
      : j.pending
        ? Date.parse(j.due) > Date.parse(status.as_of)
          ? "Scheduled"
          : "Queued"
        : j.sending
          ? "Sending"
          : "Finished";
    return (
      <div className="campaignJob" key={j.id}>
        <div className="row">
          <h3>
            <button
              className="recipientLink"
              onClick={() => open(j)}
              aria-label={"View recipients for " + j.subject}
            >
              {j.subject}
              <ChevronRight size={18} />
            </button>
          </h3>
          <span>
            {j.channel} · {heading}
          </span>
        </div>
        <div className="row">
          <span>
            {j.accepted} sent · {j.pending} pending
            {j.sending > 0 && " · " + j.sending + " sending"} · {j.total} total
          </span>
          {j.pending > 0 && (
            <strong>
              {finish
                ? "Estimated finish · " + formatTime(finish)
                : "Paused · " + plan.paused}
            </strong>
          )}
          {j.sending > 0 && !j.pending && (
            <strong>Waiting for provider confirmation</strong>
          )}
        </div>
        {j.accepted > 0 && (
          <p>
            {j.delivered} delivered · {j.engaged}{" "}
            {j.channel === "Email" ? "opened" : "read"}
            {j.channel === "Email" && " · " + j.bounced + " bounced"} ·{" "}
            {j.undelivered} undelivered
          </p>
        )}
        <progress
          value={done}
          max={j.total}
          aria-label={j.subject + " processed"}
        />
        <div className="row">
          <p>
            Start · {formatTime(j.due)}
            <br />
            {j.skipped} skipped · {j.failed} failed · {j.uncertain} unconfirmed
            {j.stopped > 0 && " · " + j.stopped + " cancelled"}
          </p>
          {admin && (
            <div className="tools">
              {j.body && (
                <button disabled={review} onClick={() => reuse(j)}>
                  Reuse message
                </button>
              )}
              {j.pending > 0 && (
                <button onClick={() => cancel(j.id)}>Cancel pending</button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <>
      {selected && (
        <CampaignRecipients
          job={status.items.find((j) => j.id === selected.id) || selected}
          close={() => open(undefined)}
          refresh={refresh}
        />
      )}
      <div className="capacityGrid">
        {(["Email", "WhatsApp"] as const).map((ch) => {
          const info = status.channels[ch],
            plan = timing[ch],
            mail = ch === "Email";
          const provider = status.provider;
          return (
            <section className="capacity" key={ch} aria-label={ch + " limits"}>
              <h3>
                {mail ? <Mail size={20} /> : <MessageCircle size={20} />}
                {ch}
              </h3>
              <dl>
                {[
                  [info.sent, "Sent in 24h"],
                  [info.pending, "Pending"],
                  [
                    plan.paused
                      ? 0
                      : Math.min(
                          plan.daily,
                          plan.monthly ?? Infinity,
                          plan.reserve,
                        ),
                    "Available",
                  ],
                ].map(([n, label]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{n}</dd>
                  </div>
                ))}
              </dl>
              <progress
                value={info.daily - plan.daily}
                max={info.daily}
                aria-label={ch + " attempts used in 24 hours"}
              />
              <p>
                {plan.daily} of {info.daily} attempts left in 24h
                {plan.monthly !== null && (
                  <>
                    {" "}
                    · {plan.monthly} of {info.monthly} left in 30 days
                  </>
                )}
              </p>
              {mail && provider && (
                <p>
                  Resend account ·{" "}
                  {provider.daily.limit === null
                    ? "Unlimited"
                    : remaining(provider.daily)}{" "}
                  left today ·{" "}
                  {provider.monthly.limit === null
                    ? "Unlimited"
                    : remaining(provider.monthly)}{" "}
                  left this month
                  <br />
                  Reserves 75 daily and 2,250 monthly for essential email.
                  {status.checked && <> Checked {formatTime(status.checked)}</>}
                </p>
              )}
              <strong>
                {plan.paused
                  ? "Paused · " + plan.paused
                  : plan.next
                    ? "Next send estimate · " + formatTime(plan.next)
                    : "No pending messages"}
              </strong>
            </section>
          );
        })}
      </div>
      <p className="campaignNote">
        Updated {formatTime(status.as_of)} · Refreshes every 30 seconds. Sent
        means the provider accepted the message. Failed and unconfirmed attempts
        also use capacity. Available capacity includes shared campaign limits
        and email reserves. Sent and pending counts cover patient campaigns.
      </p>
      <h2>Campaign queue</h2>
      {active.length ? (
        <>
          <p>
            Estimates include earlier campaigns and rolling limits. Provider
            activity and pauses may delay them.
          </p>
          {active.map(row)}
        </>
      ) : (
        <p>No campaigns in progress.</p>
      )}
      {previous.length > 0 && (
        <details className="campaignArchive">
          <summary>Campaign history · {previous.length} recent</summary>
          {previous.map(row)}
        </details>
      )}
    </>
  );
}
