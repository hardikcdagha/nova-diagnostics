import { useState, useEffect } from "react";
import { Mail, MessageCircle, RefreshCw } from "lucide-react";
import { db } from "./model";
import Select from "./Select";
type Patient = {
  id: string;
  full_name: string;
  destination: string;
  eligible: boolean;
};
type Template = {
  name: string;
  language: string;
  body: string;
  purpose: string;
};
type Job = {
  id: string;
  subject: string;
  channel: string;
  body: string;
  template?: Template;
  purpose: string;
  due: string;
  total: number;
  pending: number;
  accepted: number;
  skipped: number;
  failed: number;
  uncertain: number;
  cancelled: string | null;
};
type Status = {
  items: Job[];
  email: boolean;
  templates: Template[];
  online: boolean;
};
const time = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";
export default function Campaigns() {
  const [channel, setChannel] = useState("Email"),
    [purpose, setPurpose] = useState("Marketing"),
    [subject, title] = useState(""),
    [body, write] = useState(""),
    [template, pick] = useState<Template>(),
    [when, schedule] = useState(""),
    [search, find] = useState(""),
    [offset, page] = useState(0),
    [selected, choose] = useState<Patient[]>([]),
    [patients, show] = useState<Patient[]>([]),
    [status, update] = useState<Status>(),
    [version, reload] = useState(0),
    [notice, tell] = useState(""),
    [busy, lock] = useState(false),
    [review, confirmReview] = useState("");
  const refresh = () => reload((v) => v + 1);
  useEffect(() => {
    let live = true;
    async function load() {
      const { data, error } = await db.rpc("crm_patient_campaign", {
        action: "history",
      });
      if (live) {
        if (error) tell(error.message);
        else update(data);
      }
    }
    void load();
    const timer = setInterval(load, 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [version]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const { data, error } = await db.rpc("crm_patient_campaign", {
        action: "patients",
        args: { channel, purpose, search, offset },
      });
      if (live) {
        show(data || []);
        if (error) tell(error.message);
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [channel, purpose, search, offset, version]);
  const mail = channel === "Email",
    templates = status?.templates.filter((t) => t.purpose === purpose) || [],
    ready = status?.online && (mail ? status.email : templates.length > 0);
  function reset() {
    choose([]);
    show([]);
    page(0);
    pick(undefined);
    write("");
    tell("");
    confirmReview("");
  }
  function select(rows: Patient[]) {
    const unique = new Map(selected.map((p) => [p.destination, p]));
    for (const p of rows)
      if (p.eligible && unique.size < 500 && !unique.has(p.destination))
        unique.set(p.destination, p);
    choose([...unique.values()]);
  }
  const due = when ? new Date(when + "+05:30").toISOString() : null;
  async function submit() {
    if (busy) return;
    if (due && Date.parse(due) <= new Date().getTime()) {
      tell("Choose a future time in India.");
      confirmReview("");
      return;
    }
    lock(true);
    const { error } = await db.rpc("crm_patient_campaign", {
      action: "schedule",
      args: {
        channel,
        purpose,
        subject,
        body,
        template,
        due,
        id: review,
        audience: selected.map(({ id, destination }) => ({ id, destination })),
      },
    });
    lock(false);
    refresh();
    if (error) {
      tell(error.message);
      return;
    }
    reset();
    title("");
    schedule("");
    tell("Campaign queued. Check progress below.");
  }
  async function cancel(id: string) {
    if (
      !window.confirm(
        "Cancel all pending messages? Messages already being sent cannot be recalled.",
      )
    )
      return;
    const { error } = await db.rpc("crm_patient_campaign", {
      action: "cancel",
      args: { id },
    });
    tell(error?.message || "Pending messages cancelled.");
    refresh();
  }
  return (
    <section className="campaign">
      <div className="row">
        <h2>New campaign</h2>
        <button onClick={refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      <div className="campaignGrid">
        <div>
          <div className="tools">
            {["Email", "WhatsApp"].map((c) => (
              <button
                key={c}
                disabled={!!review}
                aria-pressed={channel === c}
                onClick={() => {
                  if (c !== channel) {
                    reset();
                    setChannel(c);
                  }
                }}
              >
                {c === "Email" ? (
                  <Mail size={18} />
                ) : (
                  <MessageCircle size={18} />
                )}
                {c}
              </button>
            ))}
          </div>
          <label>
            Purpose
            <Select
              disabled={!!review}
              value={purpose}
              onChange={(e) => {
                reset();
                setPurpose(e.target.value);
              }}
            >
              <option value="Marketing">Offers and promotions</option>
              <option value="Service">Service messages</option>
            </Select>
          </label>
          {status && !ready && (
            <p role="status">
              {!status.online
                ? "Scheduler offline."
                : mail
                  ? "Email provider setup pending."
                  : "WhatsApp setup pending. Connect Meta and add approved templates for this purpose."}
            </p>
          )}
          <label>
            {mail ? "Email subject" : "Campaign name"}
            <input
              disabled={!!review}
              value={subject}
              maxLength={150}
              onChange={(e) => title(e.target.value)}
            />
          </label>
          {!mail && (
            <label>
              Approved WhatsApp template
              <Select
                disabled={!!review}
                value={template ? JSON.stringify(template) : ""}
                onChange={(e) => {
                  const t = templates.find(
                    (t) => JSON.stringify(t) === e.target.value,
                  );
                  pick(t);
                  write(t?.body || "");
                }}
              >
                <option value="">Choose a template</option>
                {templates.map((t) => (
                  <option key={t.name + t.language} value={JSON.stringify(t)}>
                    {t.name} · {t.language}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label>
            Message
            <textarea
              rows={6}
              maxLength={4000}
              placeholder={
                mail ? "Write an offer or update…" : "Template preview"
              }
              readOnly={!mail || !!review}
              value={body}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <p>
            Keep medical details out of group messages.{" "}
            {mail && "An unsubscribe link is added automatically."}
          </p>
          <label>
            Schedule in India time
            <input
              type="datetime-local"
              disabled={!!review}
              value={when}
              onChange={(e) => schedule(e.target.value)}
            />
          </label>
          <p>Leave blank to start with the next dispatch.</p>
        </div>
        <div>
          <h3>Recipients · {selected.length} of 500 selected</h3>
          <p>
            Only patients with documented {channel} consent for{" "}
            {purpose.toLowerCase()} can be selected. Shared addresses receive
            one copy.
          </p>
          {!review && (
            <>
              <label>
                Find patients
                <input
                  type="search"
                  placeholder="Name, email or mobile"
                  value={search}
                  onChange={(e) => {
                    find(e.target.value);
                    show([]);
                    page(0);
                  }}
                />
              </label>
              <div className="tools">
                <button onClick={() => select(patients.slice(0, 30))}>
                  Select eligible on page
                </button>
                <button onClick={() => choose([])}>Clear all</button>
              </div>
              <div className="audience">
                {patients.slice(0, 30).map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      disabled={
                        !p.eligible ||
                        (!selected.some((s) => s.id === p.id) &&
                          (selected.length >= 500 ||
                            selected.some(
                              (s) => s.destination === p.destination,
                            )))
                      }
                      checked={selected.some((s) => s.id === p.id)}
                      onChange={(e) =>
                        e.target.checked
                          ? select([p])
                          : choose(selected.filter((s) => s.id !== p.id))
                      }
                    />
                    <span>
                      {p.full_name}
                      <br />
                      {p.destination || "Missing or invalid address"}{" "}
                      {p.destination && !p.eligible && " · No active consent"}
                    </span>
                  </label>
                ))}
                {!patients.length && <p>No matching patients</p>}
              </div>
              <div className="tools">
                <button
                  disabled={!offset}
                  onClick={() => {
                    show([]);
                    page(offset - 30);
                  }}
                >
                  Previous
                </button>
                Page {1 + offset / 30}
                <button
                  disabled={patients.length <= 30}
                  onClick={() => {
                    show([]);
                    page(offset + 30);
                  }}
                >
                  Next
                </button>
              </div>
              <p>
                Record permission under Patients → Contact preferences with
                channel, purpose, address and evidence.
              </p>
            </>
          )}
          {review && (
            <>
              <h3>
                Confirm {channel} · {due ? time(due) : "Next dispatch"}
              </h3>
              <div className="audience">
                {selected.map((p) => (
                  <p key={p.id}>
                    {p.full_name} · {p.destination}
                  </p>
                ))}
              </div>
              <button disabled={busy} onClick={() => confirmReview("")}>
                Edit campaign
              </button>
            </>
          )}
        </div>
      </div>
      {notice && <p role="status">{notice}</p>}
      <button
        className="primary"
        disabled={
          busy || !ready || !selected.length || !subject.trim() || !body.trim()
        }
        onClick={() => (review ? submit() : confirmReview(crypto.randomUUID()))}
      >
        {review
          ? (due ? "Schedule" : "Queue now") + " · " + selected.length
          : "Review campaign"}
      </button>
      <h2>Campaign history</h2>
      {status && !status.items.length && <p>No campaigns scheduled yet.</p>}
      {status?.items.map((j) => (
        <div className="row campaignJob" key={j.id}>
          <div>
            <strong>{j.subject}</strong>
            <p>
              {j.channel} · {time(j.due)} ·{" "}
              {j.cancelled ? "Cancelled" : j.pending + " pending"} · {j.total}{" "}
              total
            </p>
            <p>
              {j.accepted} accepted by provider · {j.skipped} skipped ·{" "}
              {j.failed} failed · {j.uncertain} unconfirmed
            </p>
          </div>
          <div className="tools">
            <button
              disabled={!!review}
              onClick={() => {
                reset();
                setChannel(j.channel);
                setPurpose(j.purpose);
                title(j.subject);
                write(j.body);
                pick(j.template);
                schedule("");
                window.scrollTo(0, 0);
              }}
            >
              Reuse message
            </button>
            {j.pending > 0 && (
              <button onClick={() => cancel(j.id)}>Cancel pending</button>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
