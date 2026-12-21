import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { db, org, day, type Item } from "./model";
import { zone } from "./tenant";
export default function Reminders({
  edit,
  version,
}: {
  edit: (r: Item) => void;
  version: number;
}) {
  const [rows, set] = useState<Item[]>([]),
    [show, toggle] = useState(false),
    [failed, error] = useState(false);
  useEffect(() => {
    let live = true;
    async function check() {
      if (document.hidden) return;
      const today = day();
      const now = new Date().toLocaleTimeString("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
      const { data, error: problem } = await db
        .from("crm_records")
        .select("*")
        .eq("workspace", org)
        .eq("archived", false)
        .in("kind", ["tasks", "events", "recalls"])
        .not("stage", "in", '("Completed","Cancelled")')
        .lte("due", today)
        .order("due")
        .limit(200);
      if (!live) return;
      error(!!problem);
      set(
        (data || []).filter(
          (r) =>
            r.due < today ||
            (r.details["Reminder time"] || r.details.Time || "00:00") <= now,
        ),
      );
    }
    check();
    const timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [version]);
  return (
    <div
      className="alerts"
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
    >
      <button
        aria-label="Team reminders"
        aria-expanded={show}
        onClick={() => toggle(!show)}
      >
        <Bell size={17} />
        {failed ? "!" : rows.length || null}
      </button>
      {show && (
        <section className="panel">
          <small>Team reminders · {zone}</small>
          <p>
            {failed
              ? "Could not load reminders."
              : rows.length
                ? "Due now and overdue · earliest 200 scheduled records"
                : "No reminders due."}
          </p>
          {rows.map((r) => (
            <button
              className="entry"
              key={r.id}
              onClick={() => {
                toggle(false);
                edit(r);
              }}
            >
              <span>
                {r.title}
                <em>
                  {r.owner_name} · {r.due}{" "}
                  {r.details["Reminder time"] || r.details.Time}
                </em>
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
