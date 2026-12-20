"use client";
import { useEffect, useState } from "react";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { useStaff } from "./AdminLayoutShell";
import { bookingDaysAhead, collectionWindows, servicePincodes } from "@/config/site";
import { today } from "../patient/profile";
import { Button, Input, Field } from "@/components/ds";
import { PatientSelect } from "../forms/PatientSelect";
import { bookingClosesAt } from "@/lib/booking";
type Window = {
  id: string;
  service: string;
  day: string;
  window_label: string;
  capacity: number;
  collector: string | null;
  is_open: boolean;
  test_codes: string[];
  pincodes: string[];
  cutoff_minutes: number;
};
export function Schedule() {
  const { canEdit } = useStaff();
  const [open, set] = useState(false);
  if (!canEdit) return null;
  return (
    <div className="mb-4">
      <Button size="sm" variant="secondary" onClick={() => set(!open)} aria-expanded={open}>
        {open ? "Close schedule" : "Manage appointment slots"}
      </Button>
      {open && <ScheduleEditor />}
    </div>
  );
}
function ScheduleEditor() {
  const [slots, set] = useState<Window[]>([]);
  const [tests, load] = useState<{ code: string; name: string }[]>([]);
  const [service, mode] = useState("lab");
  const [label, time] = useState("");
  const [chosen, pick] = useState<string[]>([]);
  const [pins, cover] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [notice, say] = useState("");
  const [update, reload] = useState(0);
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const home = service === "home";
  const start = today();
  const end = new Date(Date.parse(start) + (bookingDaysAhead - 1) * 86400000).toISOString().slice(0, 10);
  useEffect(() => {
    let live = true;
    void (async () => {
      const [a, b] = await Promise.all([
        db.from("booking_windows").select("*").gte("day", start).order("day"),
        db.from("booking_catalogue").select("code,name").gt("price_inr", 0).order("name"),
      ]);
      if (!live) return;
      if (a.error || b.error) {
        say("Couldn’t load the schedule. Refresh to retry.");
        return;
      }
      set(a.data);
      load(b.data);
    })();
    return () => {
      live = false;
    };
  }, [start, update]);
  async function save(submittedAt: number, form: FormData | null, w?: Window) {
    if (busy) return;
    const closes = w
      ? bookingClosesAt(w.day, w.window_label, w.cutoff_minutes)
      : bookingClosesAt(String(form?.get("date")), label, Number(form?.get("cutoff")));
    if (!w?.is_open && !(closes > submittedAt)) {
      say("The booking cutoff has passed. Choose a later date or time.");
      return;
    }
    wait(true);
    const schedule = db.from("booking_windows");
    const { error } = w
      ? await schedule.update({ is_open: !w.is_open }).eq("id", w.id).select("id").single()
      : await schedule
          .insert({
            day: form!.get("date"),
            service,
            capacity: Number(form!.get("capacity")),
            window_label: label,
            cutoff_minutes: Number(form!.get("cutoff")),
            pincodes: home ? pins : [],
            test_codes: chosen,
            instructions: form!.get("instructions"),
            collector: home ? form!.get("collector") : null,
          })
          .select("id")
          .single();
    wait(false);
    if (error) {
      say(
        error.code === "23505"
          ? "This session already exists."
          : "Couldn’t update availability. Check the fields and permissions.",
      );
      return;
    }
    if (!w) {
      pick([]);
      time("");
    }
    say(w?.is_open ? "Closed for new bookings. Existing bookings are unchanged." : "Slot published.");
    reload((n) => n + 1);
  }
  return (
    <form
      className="my-4 grid gap-4 rounded-xl border border-line p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save(Date.now(), new FormData(e.currentTarget));
      }}
    >
      <h2 className="font-semibold">Instant appointments · India time</h2>
      <p className="text-sm">
        Publish only staffed times and eligible tests. Each place confirms one patient. New bookings close at
        least 90 minutes before the start. A longer change cutoff also closes new bookings earlier.
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="service" label="Collection">
          <PatientSelect
            id="service"
            value={service}
            options={[
              { label: "Visit the lab", value: "lab" },
              { label: "Home collection", value: "home" },
            ]}
            onChange={(v) => {
              mode(v);
              pick([]);
            }}
          />
        </Field>
        <Field id="date" label="Date">
          <Input id="date" name="date" type="date" min={start} max={end} required />
        </Field>
        <Field id="window" label="Window">
          <PatientSelect id="window" value={label} options={collectionWindows} onChange={time} />
        </Field>
        <Field id="capacity" label="Total places">
          <Input id="capacity" name="capacity" type="number" min="1" max="250" required />
        </Field>
        <Field id="cutoff" label="Close changes this many minutes before">
          <Input id="cutoff" name="cutoff" type="number" min="0" max="10080" required />
        </Field>
        {home && (
          <Field id="collector" label="Collector">
            <Input id="collector" name="collector" required />
          </Field>
        )}
      </div>
      {home && (
        <fieldset>
          <legend>PINs on this route</legend>
          {Object.keys(servicePincodes).map((p) => (
            <label key={p} className="mr-4">
              <input
                type="checkbox"
                checked={pins.includes(p)}
                onChange={(e) => cover(e.target.checked ? [...pins, p] : pins.filter((x) => p !== x))}
              />{" "}
              {p}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend>Eligible tests ({chosen.length})</legend>
        <div className="grid max-h-48 gap-2 overflow-auto sm:grid-cols-2">
          {tests.map((t) => (
            <label key={t.code}>
              <input
                type="checkbox"
                checked={chosen.includes(t.code)}
                onChange={(e) =>
                  pick(e.target.checked ? [...chosen, t.code] : chosen.filter((x) => t.code !== x))
                }
              />{" "}
              {t.name} · {t.code}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="instructions" label="Approved instructions for this entire session" optional>
        <Input name="instructions" id="instructions" maxLength={500} />
      </Field>
      <Button type="submit" disabled={busy || !chosen.length || !label || (home && !pins.length)}>
        Publish slot
      </Button>
      <p role="status">{notice}</p>
      {slots.map((w) => {
        const expired = bookingClosesAt(w.day, w.window_label, w.cutoff_minutes) <= now;
        return (
          <div
            key={w.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-sm"
          >
            <div>
              {w.day} · {w.window_label} · {w.collector || "Lab"} · {w.capacity}{" "}
              {w.capacity === 1 ? "place" : "places"} ·{" "}
              {expired ? "Booking closed" : w.is_open ? "Open" : "Closed"}
              <p>
                {w.pincodes.length > 0 && w.pincodes.join(", ") + " · "}
                {w.test_codes.join(", ")} · {w.cutoff_minutes} min cutoff
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={busy || expired}
              onClick={() => void save(Date.now(), null, w)}
            >
              {w.is_open ? "Close slot" : "Reopen slot"}
            </Button>
          </div>
        );
      })}
    </form>
  );
}
