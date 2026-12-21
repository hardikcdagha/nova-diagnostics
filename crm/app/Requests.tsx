"use client";
import Select from "./Select";
import { useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
type Ticket = {
  id: string;
  subject: string;
  message: string;
  response: string;
  status: string;
  updated_at: string;
};
export default function Requests({
  client,
  staff = false,
  customer,
}: {
  client: SupabaseClient;
  staff?: boolean;
  customer?: string;
}) {
  const [rows, set] = useState<Ticket[]>([]),
    [version, refresh] = useState(0),
    [page, turn] = useState(0),
    [count, total] = useState(0),
    [busy, wait] = useState(false),
    [message, notify] = useState("");
  useEffect(() => {
    let live = true;
    const query = client
      .from("crm_requests")
      .select("id,subject,message,response,status,updated_at", {
        count: "exact",
      })
      .eq("workspace", "nova");
    if (!staff) {
      if (!customer) return;
      query.eq("customer", customer);
    }
    query
      .order("updated_at", { ascending: false })
      .range(page * 20, page * 20 + 19)
      .then(({ data, error, count }) => {
        if (!live) return;
        if (error) notify("Unable to load support requests.");
        set(data || []);
        total(count || 0);
      });
    return () => {
      live = false;
    };
  }, [version, page, client, customer, staff]);
  async function submit(e: FormEvent<HTMLFormElement>, r?: Ticket) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      values = new FormData(form);
    if (
      r &&
      !confirm("Publish this reply to the customer’s private support page?")
    )
      return;
    wait(true);
    const q = client.from("crm_requests");
    const result = await (
      r
        ? q
            .update({
              status: values.get("status"),
              response: values.get("response"),
            })
            .eq("id", r.id)
            .eq("updated_at", r.updated_at)
        : q.insert({
            subject: values.get("subject"),
            message: values.get("message"),
          })
    )
      .select("id")
      .single();
    wait(false);
    if (result.error) {
      notify("Could not save. Refresh and check for changes.");
      return;
    }
    notify(r ? "Reply published." : "Support request submitted.");
    form.reset();
    turn(0);
    refresh((x) => x + 1);
  }
  return (
    <>
      <div className="tools">
        <button onClick={() => refresh((x) => x + 1)}>Refresh requests</button>
        <span>{count} requests</span>
      </div>
      {!staff && (
        <form className="panel metrics" onSubmit={(e) => submit(e)}>
          <h2>New support request</h2>
          <p>
            For service questions only. Leave out medical results and payment
            details.
          </p>
          <label>
            Subject
            <input name="subject" required maxLength={150} />
          </label>
          <label>
            Message
            <textarea name="message" required maxLength={4000} />
          </label>
          <button disabled={busy} className="primary">
            Submit request
          </button>
        </form>
      )}
      <p role="status">{message}</p>
      {rows.map((r) => (
        <section className="panel metrics" key={r.id + r.updated_at}>
          <mark>{r.status}</mark>
          <h2>{r.subject}</h2>
          <p>{r.message}</p>
          {staff ? (
            <form onSubmit={(e) => submit(e, r)}>
              <label>
                Customer-visible reply
                <textarea
                  name="response"
                  defaultValue={r.response || ""}
                  required
                  maxLength={4000}
                />
              </label>
              <label>
                Status
                <Select name="status" defaultValue={r.status}>
                  {["Open", "In progress", "Resolved"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </Select>
              </label>
              <button className="primary" disabled={busy}>
                Publish reply
              </button>
            </form>
          ) : (
            r.response && (
              <p>
                <b>Nova’s reply</b> · {r.response}
              </p>
            )
          )}
        </section>
      ))}
      <div className="tools">
        <button disabled={!page} onClick={() => turn(page - 1)}>
          Previous
        </button>
        <button
          disabled={(page + 1) * 20 >= count}
          onClick={() => turn(page + 1)}
        >
          Next
        </button>
      </div>
    </>
  );
}
