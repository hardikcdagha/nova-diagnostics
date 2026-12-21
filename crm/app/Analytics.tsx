import { useState, useEffect } from "react";
import { db, money, day } from "./model";
type Summary = {
  billed: number;
  collected: number;
  forecast: number;
  referrals: { name: string; visits: number; patients: number }[];
};
export default function Analytics() {
  const [from, start] = useState(day().slice(0, 8) + "01"),
    [to, end] = useState(day()),
    [summary, set] = useState<Summary | null>(),
    [failed, error] = useState(false);
  useEffect(() => {
    let live = true;
    db.rpc("crm_nova_summary", { start_day: from, end_day: to }).then(
      ({ data, error: e }) => {
        if (live) {
          set(data);
          error(!!e || !data);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [from, to]);
  return (
    <>
      <h2>Nova performance</h2>
      <div className="tools">
        <label>
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => {
              start(e.target.value);
              set(null);
            }}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => {
              end(e.target.value);
              set(null);
            }}
          />
        </label>
      </div>
      {failed ? (
        <p role="alert">
          Could not load report. Choose up to 366 days and check your access.
        </p>
      ) : !summary ? (
        <p>Loading…</p>
      ) : (
        <>
          <div className="panel metrics">
            <p>
              Invoiced in period<b>{money(summary.billed)}</b>
            </p>
            <p>
              Collected in period<b>{money(summary.collected)}</b>
            </p>
            <p>
              Weighted open pipeline today<b>{money(summary.forecast)}</b>
            </p>
          </div>
          <h2>Referrals</h2>
          <p>
            Top 30 by visits in this period, excluding cancellations. Patient
            counts use distinct linked patient IDs per referrer.
          </p>
          <div className="panel metrics">
            {!summary.referrals.length && <p>No visits in this period.</p>}
            {summary.referrals.map((r, i) => (
              <section key={i}>
                <p>
                  {r.name}
                  <b>
                    {r.patients} patients · {r.visits} visits
                  </b>
                </p>
                <div
                  style={{
                    height: 5,
                    background: "var(--accent)",
                    borderRadius: 6,
                    width: (r.visits / summary.referrals[0].visits) * 100 + "%",
                  }}
                />
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
