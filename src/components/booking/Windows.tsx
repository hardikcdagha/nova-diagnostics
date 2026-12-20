"use client";
import { useEffect, useState } from "react";
import { patientSupabase as db } from "@/lib/supabase/patientClient";
import { windowStart, type VisitMode } from "@/lib/booking";
import { bookingDaysAhead, siteConfig } from "@/config/site";
import { Button } from "@/components/ds";

import { today } from "../patient/profile";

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
  const key = JSON.stringify(codes);
  return (
    <AvailableTimes
      key={JSON.stringify([mode, pin, key, current])}
      mode={mode}
      pin={pin}
      tests={key}
      current={current}
      pick={pick}
    />
  );
}

function AvailableTimes({
  mode,
  pin,
  tests,
  current,
  pick,
}: {
  mode: VisitMode;
  pin: string;
  tests: string;
  current?: string;
  pick: (s: Slot) => void;
}) {
  const [slots, set] = useState<Slot[] | null>(null);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const [chosen, choose] = useState("");
  useEffect(() => {
    let live = true,
      loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const { data, error } = await db.rpc("nova_windows", { mode, pin, codes: JSON.parse(tests) });
        if (!live) return;
        if (error || !Array.isArray(data)) throw Error();
        set(data);
        fail(false);
      } catch {
        if (live) fail(true);
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 45000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [mode, pin, tests, attempt]);
  const refreshButton = (
    <button
      type="button"
      className="underline"
      onClick={() => {
        set(null);
        fail(false);
        retry((n) => n + 1);
      }}
    >
      Refresh times
    </button>
  );
  if (failed) return <p role="alert">Couldn’t check availability. {refreshButton}</p>;
  if (!slots) return <p role="status">Checking availability for your tests…</p>;
  const times = slots.filter((s) => s.id && s.id !== current);
  if (!times.length)
    return (
      <p role="status">
        {current
          ? "No alternative times available. Your original appointment is unchanged."
          : "No appointments available for this selection over the next seven days."}{" "}
        {refreshButton}
      </p>
    );
  const days = nextDays(bookingDaysAhead, today());
  const selected = chosen || times[0].day;
  const list = times.filter((s) => s.day === selected);
  const lab = mode === "lab";
  return (
    <div className="schedule">
      <p>
        {lab
          ? "Choose a 15-minute lab appointment."
          : "Choose a one-hour window for your collector to arrive."}{" "}
        All times are in IST. Book at least 90 minutes ahead.
      </p>
      <fieldset>
        <legend>Choose a date</legend>
        <div className="choices slot-days">
          {days.map((d) => (
            <button
              type="button"
              key={d.value}
              disabled={!times.some((s) => s.day === d.value)}
              aria-pressed={selected === d.value}
              onClick={() => choose(d.value)}
            >
              <span>{d.weekday}</span>
              <strong>{d.day}</strong>
            </button>
          ))}
        </div>
      </fieldset>
      <div role="status" className="slot-status">
        <strong>{when(selected)}</strong> ·{" "}
        {list.length === 0
          ? "No times left. Choose another date."
          : list.length + " available " + (list.length === 1 ? "time" : "times")}
      </div>
      {(
        [
          ["Morning", 0, 720],
          ["Afternoon", 720, 1020],
          ["Evening", 1020, 1440],
        ] as const
      ).map(([period, from, to]) => {
        const group = list.filter((s) => windowStart(s.label) >= from && windowStart(s.label) < to);
        if (!group.length) return null;
        return (
          <fieldset key={period}>
            <legend>{period}</legend>
            <div className={"choices slot-times " + mode}>
              {group.map((s) => (
                <button type="button" key={s.id} aria-label={s.label} onClick={() => pick(s)}>
                  {lab ? s.label.split(" to ")[0] : s.label.replaceAll(":00", "").replace(" to ", " – ")}
                </button>
              ))}
            </div>
          </fieldset>
        );
      })}
      <p>Your time is reserved when you confirm. {refreshButton}</p>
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
