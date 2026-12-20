"use client";
import { useEffect, useState } from "react";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import type { VisitMode } from "@/lib/booking";
import { bookingDaysAhead, collectionWindows, siteConfig } from "@/config/site";
import { Button } from "@/components/ds";

function istParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

function nextDays(n: number, date: string) {
  const base = new Date(`${date}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(base.getTime() + i * 86_400_000);
    return {
      value: d.toISOString().slice(0, 10),
      weekday: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" }),
      day: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
    };
  });
}

/** Start of a window like "7:30 to 8:30 am" in minutes after midnight. */
function windowStart(w: string) {
  const m = w.toLowerCase().match(/(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 0;
  const meridiem = w.toLowerCase().match(/am|pm/)?.[0];
  let h = Number(m[1]) % 12;
  if (meridiem === "pm") h += 12;
  return h * 60 + Number(m[2] ?? 0);
}

export type Slot = { id: string | null; day: string; label: string; instructions?: string; cutoff?: string };
export const when = (day: string) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
export const deadline = (cutoff: string) =>
  new Date(cutoff).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "numeric",
    timeZone: "Asia/Kolkata",
  }) + " IST";
export function Windows({
  mode,
  pin,
  codes,
  current,
  pick,
}: {
  mode: VisitMode;
  pin: string;
  codes: string[];
  current?: string;
  pick: (slot: Slot) => void;
}) {
  const [slots, set] = useState<Slot[] | null>(null);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const key = JSON.stringify(codes);
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data, error } = await db.rpc("nova_windows", { mode, pin, codes: JSON.parse(key) });
      if (!live) return;
      if (error) {
        fail(true);
        return;
      }
      set(data);
    })();
    return () => {
      live = false;
    };
  }, [mode, pin, key, attempt]);
  if (failed)
    return (
      <p role="alert">
        Couldn’t check availability.{" "}
        <button
          type="button"
          className="underline"
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  if (!slots) return <p role="status">Checking availability for your tests…</p>;
  const times = slots.filter((s) => s.id !== current);
  if (!times.length && current)
    return <p>No alternative times available. Your original appointment is unchanged.</p>;
  const instant = times.length > 0;
  const now = istParts();
  const days = nextDays(bookingDaysAhead, now.date);
  const choices = instant
    ? times
    : days.flatMap(({ value: day }) =>
        collectionWindows
          .filter((label) => day !== now.date || windowStart(label) > now.minutes + 90)
          .map((label) => ({ day, label, id: null })),
      );
  return (
    <div className="schedule">
      {instant ? (
        <p>Available times in India. Your time is reserved when you confirm.</p>
      ) : (
        <p role="status">
          No instant appointments available for this selection. You can request a preferred time instead. Nova will
          confirm availability separately.
        </p>
      )}
      {days.map(({ value }) => {
        const seen = new Set<string>();
        const list = choices.filter((s) => s.day === value && !seen.has(s.label) && seen.add(s.label));
        return !list.length ? null : (
          <fieldset key={value}>
            <legend>{when(value)}</legend>
            <div className="choices">
              {list.map((s) => (
                <button type="button" key={s.label} onClick={() => pick(s)}>
                  {s.label}
                </button>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
type ChangeProps = {
  id: string;
  window_id: string | null;
  change_before: string | null;
  visit_mode: VisitMode | null;
  pincode: string | null;
  status: string;
  online_reference: string | null;
  booking_quote: { tests: { code: string }[] } | null;
};
export function ManageBooking({ booking: b, staff = false }: { booking: ChangeProps; staff?: boolean }) {
  const [action, choose] = useState("");
  const [next, select] = useState<Slot | null>(null);
  const [error, message] = useState("");
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  if (!b.online_reference || !b.visit_mode || !["Confirmed", "New", "Viewed", "Called"].includes(b.status))
    return null;
  if (!staff && b.change_before && Date.parse(b.change_before) <= now)
    return (
      <p>
        Online changes have closed.{" "}
        <a className="underline" href={"tel:" + siteConfig.phone}>
          Call the lab for help
        </a>
        .
      </p>
    );
  async function change() {
    if (busy) return;
    setBusy(true);
    const client = staff ? (await import("@/lib/supabase/staffClient")).staffSupabase : db;
    const { error } = await client.rpc("nova_appointment", {
      action,
      request_key: b.id,
      window_key: next?.id ?? null,
    });
    if (!error) {
      location.reload();
      return;
    }
    message(
      error.message.includes("WINDOW_TAKEN")
        ? "That time has filled. Your original appointment is unchanged."
        : "Couldn’t update this appointment. Refresh to check its status.",
    );
    choose("");
    select(null);
    setBusy(false);
  }
  return (
    <div className="grid gap-3">
      {b.change_before && <p className="text-sm">Online changes until {deadline(b.change_before)}</p>}
      {error && <p role="alert">{error}</p>}
      {!action ? (
        <div className="flex flex-wrap gap-3">
          {b.window_id && (
            <Button type="button" size="sm" variant="secondary" onClick={() => choose("reschedule")}>
              Reschedule
            </Button>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={() => choose("cancel")}>
            Cancel booking
          </Button>
        </div>
      ) : (
        <>
          {action === "reschedule" && !next ? (
            <Windows
              mode={b.visit_mode}
              pin={b.pincode || ""}
              codes={b.booking_quote?.tests.map((x) => x.code) ?? []}
              current={b.window_id!}
              pick={select}
            />
          ) : (
            <>
              <p>
                {next
                  ? "Change to " + when(next.day) + " · " + next.label + "?"
                  : "Cancel this booking? This cannot be undone."}
              </p>
              {next?.instructions && <p>{next.instructions}</p>}
              <Button type="button" disabled={busy} onClick={change}>
                {next ? "Confirm new time" : "Yes, cancel booking"}
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              choose("");
              select(null);
            }}
          >
            Keep current booking
          </Button>
        </>
      )}
    </div>
  );
}
