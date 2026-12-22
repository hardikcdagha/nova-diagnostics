import Link from "next/link";
import Select from "./Select";
import { Assistant, Delivery } from "./Outreach";
import { Attachments, Receipt, Renew } from "./Attachments";
import { nova } from "./tenant";
import { operationsFor } from "./operations";
import { company, currency, zone } from "./tenant";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { X, Plus, Printer } from "lucide-react";
import {
  db,
  blank,
  org,
  modules,
  feeds,
  item,
  key,
  label,
  stages,
  money,
  type Item,
} from "./model";

const relations: Record<string, string[]> = {
  patients: ["visits", "patient_id"],
  doctors: ["visits", "doctor_id"],
  home: ["visits", "home_collection_id"],
  visits: ["bills", "visit_id"],
  bills: ["receipts", "invoice_id"],
};
type Change = { action: string; happened_at: string; stage: string };
export default function Editor({
  initial,
  edit,
  saved,
  user,
}: {
  initial: Item;
  edit: (r?: Item) => void;
  saved: () => void;
  user: string;
}) {
  const [r, set] = useState(initial),
    [links, link] = useState<Item[]>([]),
    [changes, history] = useState<Change[]>([]),
    [extra, fields] = useState<string[]>([]),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const { id, kind, details } = r,
    mod = modules[kind],
    source = feeds[kind];
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    let live = true;
    async function load() {
      const custom = await db
        .from("crm_records")
        .select("title")
        .eq("workspace", org)
        .eq("kind", "fields")
        .eq("archived", false)
        .eq("stage", "Active")
        .eq("details->>Module", kind);
      if (!live) return;
      if (custom.error) fail("Could not load custom fields.");
      fields((custom.data || []).map((f) => f.title));
      if (!id) return;
      const records = await db
        .from("crm_records")
        .select("*")
        .eq("workspace", org)
        .eq("related", key(initial))
        .eq("archived", false)
        .order("updated_at", { ascending: false })
        .limit(50);
      const children: Item[] = records.data || [];
      let problem = !!records.error;
      if (relations[kind]) {
        const [child, column] = relations[kind],
          f = feeds[child];
        const { data, error } = await db
          .from(f.table)
          .select(
            [
              ...new Set(
                ["id", f.name, ...f.fields, f.date, f.amount, f.order].filter(
                  Boolean,
                ),
              ),
            ].join(","),
          )
          .eq(column, id)
          .order(f.order, { ascending: false })
          .limit(50);
        problem ||= !!error;
        for (const row of data || [])
          children.push(item(child, row as unknown as Record<string, string>));
      }
      if (!source) {
        const { data, error } = await db
          .from("crm_history")
          .select("action,happened_at,stage")
          .eq("workspace", org)
          .eq("record_id", id)
          .order("happened_at", { ascending: false })
          .limit(30);
        problem ||= !!error;
        if (live) history(data || []);
      }
      if (live) {
        link(children);
        if (problem) fail("Some related records could not be loaded.");
      }
    }
    load();
    return () => {
      live = false;
      d.close();
    };
  }, [initial, id, kind, source]);
  function update(changes: Partial<Item>) {
    set({ ...r, ...changes });
  }
  function detail(field: string, value: string) {
    update({ details: { ...details, [field]: value } });
  }
  async function save(e: FormEvent, archive = false) {
    e.preventDefault();
    if (busy) return;
    if (source && kind !== "enquiry") return;
    if (
      source &&
      !confirm(
        "Change this status in Nova Diagnostics to " +
          r.stage +
          "? This does not send a message.",
      )
    )
      return;
    wait(true);
    fail("");
    const values = {
      title: r.title.trim(),
      stage: r.stage,
      due: r.due || null,
      amount: r.amount ?? null,
      details,
      related: r.related || null,
      owner_name: r.owner_name || null,
    };
    const action = source
      ? db
          .from(source.table)
          .update({ status: r.stage })
          .eq("id", id)
          .eq("updated_at", initial.updated_at)
      : id
        ? db
            .from("crm_records")
            .update(archive ? { archived: !initial.archived } : values)
            .eq("workspace", org)
            .eq("id", id)
            .eq("updated_at", initial.updated_at)
        : db.from("crm_records").insert({ ...values, workspace: org, kind });
    const { error, data } = await action.select("id").maybeSingle();
    wait(false);
    if (error || !data)
      fail(
        error
          ? "Save failed. Check your access and field values."
          : "Record changed. Refresh before editing again.",
      );
    else saved();
  }
  const status = (
    <label>
      Status
      <Select
        value={r.stage}
        onChange={(e) => update({ stage: e.target.value })}
      >
        {Array.from(new Set([initial.stage, ...stages(kind)])).map((s) => (
          <option key={s}>{s}</option>
        ))}
      </Select>
    </label>
  );
  const printable = ["quotes", "invoices"].includes(kind);
  return (
    <dialog ref={dialog} onCancel={() => edit()} aria-label={label(kind)}>
      <div className="row">
        <small>{label(kind)}</small>
        <button aria-label="Close" onClick={() => edit()}>
          <X size={20} />
        </button>
      </div>
      <h2>{id ? initial.title : "New record"}</h2>
      <form onSubmit={save}>
        {source ? (
          <>
            <dl>
              {Object.entries(details)
                .filter(
                  ([k, v]) =>
                    v != null && v !== "" && !/(^id$|_id$|updated_at)/.test(k),
                )
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k.replaceAll("_", " ")}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
            </dl>
            <div className="tools">
              {operationsFor(initial).map(([text, href]) => (
                <Link
                  prefetch={false}
                  className="opsLink"
                  key={href}
                  href={href}
                >
                  {text}
                </Link>
              ))}
            </div>
            {kind === "enquiry" && status}
          </>
        ) : (
          <>
            {kind === "rules" && (
              <p>
                When a record enters the chosen stage, create a linked task with
                this title. Leave the owner empty to inherit the record owner.
              </p>
            )}
            {r.related && (
              <p>
                Linked to {label(r.related.split(":")[0])} ·{" "}
                {details["Linked record"]}
              </p>
            )}
            <label>
              {kind === "fields" ? "Field name" : "Name or title"}
              <input
                required
                maxLength={240}
                value={r.title}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <div className="pair">
              {status}
              {kind === "leads" && r.stage === "Converted" && (
                <p>
                  Saving will create a linked contact if one does not exist.
                </p>
              )}
              <label>
                Owner
                <input
                  value={r.owner_name || ""}
                  onChange={(e) => update({ owner_name: e.target.value })}
                />
              </label>
              {!mod.admin && (
                <label>
                  {kind === "subscriptions"
                    ? "Next billing date"
                    : "Due or scheduled date"}
                  <input
                    type="date"
                    value={r.due || ""}
                    onChange={(e) => update({ due: e.target.value })}
                  />
                </label>
              )}
              {mod.value && (
                <label>
                  Total amount ({currency})
                  <input
                    type="number"
                    min={0}
                    step=".01"
                    value={r.amount ?? ""}
                    onChange={(e) =>
                      update({
                        amount: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  />
                </label>
              )}
            </div>
            {[
              ...new Set([
                ...mod.fields,
                ...extra,
                ...Object.keys(details).filter(
                  (k) => !["Notes", "Linked record"].includes(k),
                ),
              ]),
            ].map((k) => (
              <label key={k}>
                {k}
                {kind === "consents" && (k === "Channel" || k === "Purpose") ? (
                  <Select
                    value={details[k] || ""}
                    required
                    onChange={(e) => detail(k, e.target.value)}
                  >
                    <option value="">Choose {k}</option>
                    {[
                      ...new Set([
                        ...(k === "Channel"
                          ? ["Email", "WhatsApp", "Phone", "SMS"]
                          : ["Marketing", "Service"]),
                        ...(details[k] ? [details[k]] : []),
                      ]),
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                ) : k === "Billing period" && kind === "subscriptions" ? (
                  <Select
                    value={details[k] || ""}
                    required
                    onChange={(e) => detail(k, e.target.value)}
                  >
                    <option value="">Choose period</option>
                    <option>Monthly</option>
                    <option>Quarterly</option>
                    <option>Yearly</option>
                  </Select>
                ) : k === "Repeat" && kind === "tasks" ? (
                  <Select
                    value={details[k] || ""}
                    onChange={(e) => detail(k, e.target.value)}
                  >
                    <option value="">No repeat</option>
                    <option>Daily</option>
                    <option>Weekly</option>
                    <option>Monthly</option>
                  </Select>
                ) : k === "Body" ? (
                  <textarea
                    rows={6}
                    value={details[k] || ""}
                    onChange={(e) => detail(k, e.target.value)}
                  />
                ) : k === "Module" && mod.admin ? (
                  <Select
                    required
                    value={details.Module || ""}
                    onChange={(e) =>
                      update({
                        details: {
                          ...details,
                          Module: e.target.value,
                          ...(kind === "rules"
                            ? { "When stage becomes": "" }
                            : {}),
                        },
                      })
                    }
                  >
                    <option value="">Select module</option>
                    {Object.keys(modules)
                      .filter(
                        (m) =>
                          !modules[m].admin &&
                          (kind !== "rules" || m !== "tasks"),
                      )
                      .map((m) => (
                        <option key={m} value={m}>
                          {label(m)}
                        </option>
                      ))}
                  </Select>
                ) : k === "When stage becomes" && kind === "rules" ? (
                  <Select
                    required
                    value={details[k] || ""}
                    onChange={(e) => detail(k, e.target.value)}
                  >
                    <option value="">Select stage</option>
                    {modules[details.Module]?.stages?.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </Select>
                ) : (
                  <input
                    readOnly={
                      k === "Campaign ID" ||
                      k === "Previous task" ||
                      k === "Amount received"
                    }
                    value={details[k] || ""}
                    type={
                      k === "Email"
                        ? "email"
                        : k === "Time" || k === "Reminder time"
                          ? "time"
                          : k.endsWith(" date")
                            ? "date"
                            : [
                                  "Probability %",
                                  "Score",
                                  "Delay in days",
                                ].includes(k)
                              ? "number"
                              : "text"
                    }
                    min="0"
                    max={k === "Delay in days" ? 999 : 100}
                    onChange={(e) => detail(k, e.target.value)}
                  />
                )}
              </label>
            ))}
            {nova && ["calls", "campaigns"].includes(kind) && (
              <Assistant
                apply={(body) => {
                  if (
                    !details.Body ||
                    confirm("Replace the current message body?")
                  )
                    update({
                      details: { ...details, Body: body, Channel: "Email" },
                    });
                }}
              />
            )}
            <label>
              Internal notes
              <textarea
                rows={3}
                value={details.Notes || ""}
                onChange={(e) => detail("Notes", e.target.value)}
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="tools">
          {(!source || kind === "enquiry") && (
            <button
              className="primary"
              disabled={busy || (!!source && initial.stage === r.stage)}
            >
              Save changes
            </button>
          )}
          {id && mod && (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                if (
                  confirm(
                    "Change archive status? Unsaved edits will be discarded.",
                  )
                )
                  save(e, true);
              }}
            >
              {r.archived ? "Restore" : "Archive"}
            </button>
          )}
          {printable && id && (
            <button type="button" onClick={() => window.print()}>
              <Printer size={16} />
              Print saved copy
            </button>
          )}
        </div>
      </form>
      {id &&
        kind === "subscriptions" &&
        r === initial &&
        !r.archived &&
        r.stage === "Active" && <Renew r={initial} saved={saved} />}
      {id && kind === "documents" && !r.archived && <Attachments id={id} />}
      {id && kind === "invoices" && !r.archived && r === initial && (
        <Receipt r={initial} saved={saved} />
      )}
      {id && nova && ["calls", "campaigns"].includes(kind) && (
        <Delivery r={initial} dirty={r !== initial} saved={saved} />
      )}
      {id && (
        <section>
          <h2>Related activity</h2>
          <div className="tools">
            {[
              "tasks",
              "calls",
              "events",
              ...(["leads", "companies", "contacts", "enquiry"].includes(kind)
                ? ["deals", "contacts", "quotes"]
                : []),
              ...(kind === "enquiry" ? ["leads"] : []),
              ...(kind === "doctors" ? ["visitsales"] : []),
              ...(kind === "patients"
                ? ["feedback", "recalls", "consents"]
                : []),
              ...(kind === "quotes" ? ["invoices"] : []),
              ...(kind === "contacts" ? ["consents"] : []),
              ...(kind === "projects" ? ["documents"] : []),
            ].map((k) => (
              <button
                key={k}
                onClick={() =>
                  edit({
                    ...blank(k, user),
                    related: key(initial),
                    ...(k === "invoices"
                      ? {
                          title: initial.title,
                          amount: initial.amount,
                          details: {
                            ...initial.details,
                            "Linked record": initial.title,
                          },
                        }
                      : k === "calls" || k === "consents"
                        ? {
                            details: {
                              "Linked record": initial.title,
                              Channel: "Email",
                              Email: details.email || details.Email || "",
                              ...(k === "calls"
                                ? {
                                    Phone:
                                      details.mobile || details.Phone || "",
                                    Direction: "Outbound",
                                  }
                                : {
                                    Purpose: "Marketing",
                                    Phone:
                                      details.mobile || details.Phone || "",
                                  }),
                            },
                          }
                        : k === "leads" || k === "contacts"
                          ? {
                              title: initial.title,
                              details: {
                                "Linked record": initial.title,
                                Phone: details.mobile || details.Phone || "",
                                Email: details.email || details.Email || "",
                                Source: label(kind),
                              },
                            }
                          : { details: { "Linked record": initial.title } }),
                  })
                }
              >
                <Plus size={14} />
                {label(k)}
              </button>
            ))}
          </div>
          <p>Latest 50 linked records per source</p>
          {links.map((l) => (
            <button key={key(l)} className="entry" onClick={() => edit(l)}>
              <span>
                {l.title}
                <em>
                  {label(l.kind)} · {l.due || l.stage}
                </em>
              </span>
              {l.amount != null && money(l.amount)}
            </button>
          ))}
          {changes.map((c) => (
            <p key={c.happened_at}>
              {c.action} · {c.stage} ·{" "}
              {new Date(c.happened_at).toLocaleString("en-IN", {
                timeZone: zone,
              })}{" "}
              {zone}
            </p>
          ))}
        </section>
      )}
      {printable && (
        <div className="printCopy">
          <h1>{company}</h1>
          <h2>
            {kind === "quotes" ? "Quotation" : "Invoice"} · {initial.title}
          </h2>
          <p>
            {initial.stage} · {initial.due}
          </p>
          <p>{initial.details.Customer}</p>
          <p>{initial.details["Line items"]}</p>
          <h2>Total {money(Number(initial.amount))}</h2>
          <p>{initial.details.Terms}</p>
        </div>
      )}
    </dialog>
  );
}
