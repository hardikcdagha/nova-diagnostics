import test from "node:test";
import assert from "node:assert/strict";
import { recentlyActive, reviewNotices } from "../src/lib/staffSecurity.ts";

const as_of = "2026-12-22T13:00:00+05:30";
const make = (date, extra = {}) => ({
  account: 1,
  name: "Team",
  signed_in: date + "+05:30",
  first_seen: date + "+05:30",
  open: true,
  new_browser: false,
  ...extra,
});
const notices = (sessions) => reviewNotices({ as_of, sessions, bursts: [] });
test("opening and closing boundaries use IST on weekdays and Sunday", () => {
  for (const [day, last, close] of [
    ["2026-12-20", "12:59", "13:00"],
    ["2026-12-21", "21:59", "22:00"],
  ]) {
    const rows = ["07:59", "08:00", last, close].map((t) => make(day + "T" + t));
    assert.deepEqual(
      notices(rows).map((n) => n.at),
      [rows[3].signed_in, rows[0].signed_in],
    );
  }
});
test("a burst is per account and covers a rolling ten minutes", () => {
  const rows = [0, 3, 5, 10, 11].map((t) => make("2026-12-22T09:" + String(t).padStart(2, "0")));
  assert.equal(notices(rows.slice(0, 3)).length, 0);
  assert.equal(notices(rows.slice(0, 4).reverse()).length, 1);
  assert.equal(notices([rows[0], rows[1], rows[2], rows[4]]).length, 0);
  assert.equal(notices([rows[0], rows[1], rows[2], { ...rows[3], account: 2 }]).length, 0);
});
test("old sign-ins age out and ended sessions are never active", () => {
  const old = make("2026-12-04T01:00", { new_browser: true });
  assert.equal(notices([old]).length, 0);
  const active = { ...old, first_seen: as_of, last_seen: as_of };
  assert.equal(notices([active]).length, 1);
  assert.equal(recentlyActive(active, Date.parse(as_of)), true);
  assert.equal(recentlyActive({ ...active, open: false }, Date.parse(as_of)), false);
  assert.equal(recentlyActive(active, Date.parse(as_of) + 301000), false);
});
