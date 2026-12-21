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
import CampaignProgress from "./CampaignProgress";
import { formatTime as time, type Status } from "./campaignTiming";
export default function Campaigns({ admin }: { admin: boolean }) {
  const [channel, setChannel] = useState("Email"),
    [purpose, setPurpose] = useState("Marketing"),
    [subject, title] = useState(""),
    [body, write] = useState(""),
    [when, schedule] = useState(""),
    [search, find] = useState(""),
    [offset, page] = useState(0),
    [selected, choose] = useState<Patient[]>([]),
    [patients, show] = useState<Patient[]>([]),
    [status, update] = useState<Status>(),
    [version, reload] = useState(0),
    [refreshError, setRefreshError] = useState(false),
    [notice, tell] = useState(""),
    [busy, lock] = useState(false),
    [review, confirmReview] = useState("");
  const refresh = () => reload((v) => v + 1);
  useEffect(() => {
    let live = true;
    async function load() {
      const { data, error } = await db.rpc("crm_campaign_status");
      if (live) {
        if (error) {
          update(undefined);
          setRefreshError(true);
        } else {
          setRefreshError(false);
          update(data);
        }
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
    if (!admin) return;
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
  }, [admin, channel, purpose, search, offset, version]);
  const mail = channel === "Email",
    ready = status?.online && (mail ? status.email : status.whatsapp);
  function reset() {
    choose([]);
    show([]);
    page(0);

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

        due,
        id: review,
        audience: selected.map(({ id, destination }) => ({ id, destination })),
      },
    });
    lock(false);
    refresh();
    if (error) {
      tell(error.message);
      document.querySelector(".campaign")?.scrollIntoView();
      return;
    }
    reset();
    title("");
    schedule("");
    tell("Campaign queued. Check progress below.");
    document.querySelector(".campaign")?.scrollIntoView();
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
        <h2>Sending limits</h2>
        <button onClick={refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {status ? (
        <CampaignProgress
          refresh={refresh}
          status={status}
          admin={admin}
          review={!!review}
          cancel={cancel}
          reuse={(j) => {
            reset();
            setChannel(j.channel);
            setPurpose(j.purpose || "Marketing");
            title(j.subject);
            write(j.body || "");
            schedule("");
            document.getElementById("compose-campaign")?.scrollIntoView();
          }}
        />
      ) : (
        <p role="status">
          {refreshError
            ? "Unable to load campaign status. Try Refresh."
            : "Loading campaign status…"}
        </p>
      )}
      {admin && (
        <>
          <h2 id="compose-campaign">New campaign</h2>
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
                      : "Nova WhatsApp is disconnected. Check the linked device before scheduling."}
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
              {!mail && ready && (
                <p role="status">
                  Nova WhatsApp connected · Messages are sent individually
                </p>
              )}
              <label>
                Message
                <textarea
                  rows={6}
                  maxLength={4000}
                  placeholder={
                    mail
                      ? "Write an offer or update…"
                      : "Write a WhatsApp offer or update…"
                  }
                  readOnly={!!review}
                  value={body}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <p>
                Keep medical details out of group messages.{" "}
                {mail && "Campaign emails measure opens when images load."} An
                unsubscribe link is added automatically.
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
              {mail ? (
                <>
                  <p>
                    All email campaigns share 20 attempts per rolling 24 hours
                    and 500 per rolling 30 days, at least five minutes apart.
                    Messages stay queued when capacity is reserved for reports
                    and essential email. Allow about 25 days for 500 recipients,
                    longer if other mail needs priority.
                  </p>
                  {status?.email_hold && (
                    <p role="status">Bulk email paused · {status.email_hold}</p>
                  )}
                </>
              ) : (
                <p>
                  All WhatsApp campaigns share a limit of 50 attempts in any 24
                  hours, at least 10 minutes apart. Your start time is the
                  earliest send time. Remaining messages stay queued. Allow
                  about 10 days for 500 recipients, longer if other campaigns
                  are waiting.
                </p>
              )}
            </div>
            <div>
              <h3>Recipients · {selected.length} of 500 selected</h3>
              <p>
                Only patients with documented {channel} consent for{" "}
                {purpose.toLowerCase()} can be selected. Shared addresses
                receive one copy.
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
                          {p.destination &&
                            !p.eligible &&
                            " · No active consent"}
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
          <button
            className="primary"
            disabled={
              busy ||
              !ready ||
              !selected.length ||
              !subject.trim() ||
              !body.trim()
            }
            onClick={() =>
              review ? submit() : confirmReview(crypto.randomUUID())
            }
          >
            {review
              ? (due ? "Schedule" : "Queue now") + " · " + selected.length
              : "Review campaign"}
          </button>
        </>
      )}
    </section>
  );
}
