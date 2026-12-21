import Select from "./Select";
import { useState, useEffect, type FormEvent } from "react";
import { db, org, type Item, money } from "./model";
type Version = { version_id: number; filename: string; created_at: string };
export function Attachments({ id }: { id: string }) {
  const [rows, set] = useState<Version[]>([]),
    [message, notify] = useState(""),
    [busy, wait] = useState(false),
    [version, reload] = useState(0);
  useEffect(() => {
    let live = true;
    db.from("crm_files")
      .select("version_id,filename,created_at")
      .eq("workspace", org)
      .eq("record_id", id)
      .order("version_id", { ascending: false })
      .then(({ error, data }) => {
        if (live) {
          set(data || []);
          if (error) notify("Unable to load files.");
        }
      });
    return () => {
      live = false;
    };
  }, [id, version]);
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      file = new FormData(form).get("file");
    if (
      !(file instanceof File) ||
      !file.size ||
      file.size > 2097152 ||
      !/[.](pdf|png|jpe?g)$/i.test(file.name)
    ) {
      notify("Choose a PDF, PNG or JPEG up to 2 MiB.");
      return;
    }
    wait(true);
    try {
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const { error } = await db.from("crm_files").insert({
        workspace: org,
        record_id: id,
        filename: file.name,
        content,
      });
      if (error) throw error;
      form.reset();
      notify("Saved a new version.");
      reload((x) => x + 1);
    } catch {
      notify("Upload failed. Check access and file size.");
    } finally {
      wait(false);
    }
  }
  async function download(r: Version) {
    try {
      const { data, error } = await db
        .from("crm_files")
        .select("content")
        .eq("workspace", org)
        .eq("record_id", id)
        .eq("version_id", r.version_id)
        .single();
      if (error) throw error;
      const blob = new Blob(
        [Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0))],
        { type: "application/octet-stream" },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = r.filename.replace(/[^\w.-]/g, "_");
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch {
      notify("Could not retrieve this version.");
    }
  }
  return (
    <section>
      <h2>Private file versions</h2>
      <p>
        Visible to this workspace’s staff. Keep patient reports in Nova’s report
        system.
      </p>
      <form onSubmit={upload}>
        <label>
          PDF, JPEG or PNG · 2 MiB maximum
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            name="file"
            required
          />
        </label>
        <button disabled={busy} className="primary">
          Upload version
        </button>
      </form>
      <p role="status">{message}</p>
      {rows.map((r, i) => (
        <button key={r.version_id} onClick={() => download(r)}>
          v{rows.length - i} · {r.filename} ·{" "}
          {new Date(r.created_at).toLocaleDateString()}
        </button>
      ))}
    </section>
  );
}
export function Receipt({ r, saved }: { r: Item; saved: () => void }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const due =
    Math.round(
      (Number(r.amount) - Number(r.details["Amount received"] || 0)) * 100,
    ) / 100;
  if (!["Issued", "Part paid"].includes(r.stage) || !due || due < 0)
    return null;
  async function receive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      paid = Number(f.get("paid"));
    if (
      !confirm(
        "Record " +
          money(paid) +
          " already received for this CRM invoice? No money will be charged.",
      )
    )
      return;
    wait(true);
    const { error } = await db.rpc("crm_receive", {
      invoice: r.id,
      org,
      expected: r.updated_at,
      paid,
      method: f.get("method"),
      receipt: f.get("reference"),
    });
    wait(false);
    if (error)
      fail(
        "Payment could not be confirmed. Reload and check the invoice before retrying.",
      );
    else saved();
  }
  return (
    <form onSubmit={receive}>
      <h2>Balance · {money(due)}</h2>
      <label>
        Amount received
        <input
          required
          name="paid"
          type="number"
          min=".01"
          step=".01"
          max={due}
        />
      </label>
      <label>
        Method
        <Select name="method">
          {["Cash", "UPI", "Bank transfer", "Card", "Cheque"].map((m) => (
            <option key={m}>{m}</option>
          ))}
        </Select>
      </label>
      <label>
        Receipt reference
        <input name="reference" maxLength={140} />
      </label>
      <button className="primary" disabled={busy}>
        Record receipt
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export function Renew({ r, saved }: { r: Item; saved: () => void }) {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function renew() {
    if (
      busy ||
      !confirm(
        "Create a draft invoice for " +
          money(Number(r.amount)) +
          " dated " +
          r.due +
          " and advance the next billing date? This will not charge or email the customer.",
      )
    )
      return;
    wait(true);
    const { error } = await db.rpc("crm_renew", {
      org,
      plan_id: r.id,
      expected: r.updated_at,
    });
    if (error) {
      fail(
        "Could not create the renewal. Check the customer, period and amount, then refresh before retrying.",
      );
      wait(false);
    } else saved();
  }
  return (
    <div className="tools">
      <button
        className="primary"
        onClick={renew}
        disabled={!r.amount || !r.due || busy}
      >
        Draft invoice & advance billing date
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
