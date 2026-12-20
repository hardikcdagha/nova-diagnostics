"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { useStaff } from "./AdminLayoutShell";
import { bookingDaysAhead } from "@/config/site";
import { today } from "../patient/profile";
import { Button } from "@/components/ds";
import { when } from "../booking/Windows";

type Slot = {
  id: string;
  service: "lab" | "home";
  label: string;
  closed: boolean;
  blocked: number[];
  booked: Record<number, string>;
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
  const [day, choose] = useState(today);
  const [team, switchTeam] = useState<Slot["service"]>("lab");
  const [calendar, show] = useState<{ day: string; slots: Slot[] }>();
  const [busy, setBusy] = useState(false);
  const [error, message] = useState("");
  const sequence = useRef(0);
  const saving = useRef(false);
  const first = today();
  const days = Array.from({ length: bookingDaysAhead }, (_, i) =>
    new Date(Date.parse(first + "T00:00Z") + i * 86400000).toISOString().slice(0, 10),
  );
  const date = days.includes(day) ? day : first;

  const refresh = useCallback(
    async (change?: { slot_id: string; lane: number; blocked: boolean }) => {
      if (saving.current || (!change && document.hidden)) return;
      const token = ++sequence.current;
      if (change) {
        saving.current = true;
        setBusy(true);
      }
      try {
        const { data, error } = await db.rpc("nova_staff_day", { target_day: date, ...change });
        if (sequence.current !== token) return;
        if (error || !Array.isArray(data)) throw Error(error?.message);
        show({ day: date, slots: data });
        message("");
      } catch (err) {
        if (sequence.current === token) {
          message(
            err instanceof Error && err.message.includes("WINDOW_TAKEN")
              ? "A patient has already booked that place. Refresh the calendar."
              : "Couldn’t verify the schedule. Refresh before making changes.",
          );
          show(undefined);
        }
      } finally {
        if (change) {
          saving.current = false;
          setBusy(false);
        }
      }
    },
    [date],
  );
  useEffect(() => {
    const update = () => void refresh();
    const initial = setTimeout(update, 0);
    const timer = setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);
  const rows = calendar?.day === date ? calendar.slots.filter((s) => s.service === team) : [];
  const staff = team === "lab" ? "Lab" : "Collector";
  const booked = rows.reduce((n, s) => n + Object.keys(s.booked).length, 0);
  const free = rows.reduce(
    (n, s) => n + (s.closed ? 0 : 2 - Object.keys(s.booked).length - s.blocked.length),
    0,
  );

  return (
    <section
      aria-label="Staff calendar"
      className="my-4 grid min-w-0 gap-4 rounded-xl border border-line p-3 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Staff calendar · IST</h2>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            disabled={busy}
            aria-pressed={date === d}
            className="min-h-11 rounded-lg border border-line px-3 text-sm aria-pressed:bg-slate-900 aria-pressed:text-white"
            onClick={() => choose(d)}
          >
            {when(d)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(["lab", "home"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={team === t}
            className="min-h-11 rounded-lg border border-line px-3 text-sm aria-pressed:bg-teal-800 aria-pressed:text-white"
            onClick={() => switchTeam(t)}
          >
            {t === "lab" ? "Lab visits · 15 min" : "Home collection · 1 hr"}
          </button>
        ))}
      </div>
      <p className="text-sm">
        Each column represents one staff member. Online bookings close 90 minutes before the start.
        {team === "home"
          ? " For a longer trip, block the next hour for the same collector."
          : " Block a place for a break or a walk-in."}{" "}
        Changes apply immediately.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows.length ? (
        <p role="status">Checking appointments…</p>
      ) : (
        <>
          <p role="status" className="text-sm font-medium">
            {when(date)} · {booked} booked · {free} available
          </p>
          <div className="max-h-[58vh] overflow-auto rounded-lg border border-line">
            <table className="w-full table-fixed text-center text-sm">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  <th scope="col" className="px-1 py-3">
                    Time
                  </th>
                  {[1, 2].map((n) => (
                    <th key={n} scope="col">
                      {staff} {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id} className="border-t border-line">
                    <th scope="row" className="px-1 py-2 font-medium">
                      {s.label.split(" to ")[0]}
                    </th>
                    {[1, 2].map((n) => {
                      const id = s.booked[n];
                      const blocked = s.blocked.includes(n);
                      const label = staff + " " + n + " · " + s.label;
                      return (
                        <td key={n} className="p-1">
                          {id ? (
                            <a
                              className="inline-flex min-h-11 items-center rounded-lg bg-teal-50 px-2 font-medium text-teal-900 underline"
                              aria-label={"Open booking for " + label}
                              href={"/admin/home-collections/?id=" + id}
                            >
                              Booked
                            </a>
                          ) : s.closed ? (
                            <span className="text-slate-500">Closed</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={(blocked ? "Release " : "Block ") + label}
                              className={
                                "min-h-11 rounded-lg px-2 text-sm disabled:opacity-50 " +
                                (blocked
                                  ? "bg-amber-100 text-amber-950"
                                  : "border border-line hover:bg-slate-50")
                              }
                              onClick={() => void refresh({ slot_id: s.id, lane: n, blocked: !blocked })}
                            >
                              {blocked ? "Release" : "Block"}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
