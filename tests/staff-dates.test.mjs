import assert from "node:assert/strict";
import test from "node:test";
import { formatDayRange, istDay, shiftDay } from "../src/lib/format.ts";

test("the India report year changes at 18:30 UTC", () => {
  assert.equal(istDay("2026-12-31T18:29:59.999Z"), "2026-12-31");
  assert.equal(istDay("2026-12-31T18:30:00Z"), "2027-01-01");
});

test("seven inclusive calendar days cross months and leap years", () => {
  assert.equal(shiftDay("2026-12-20", -6), "2026-12-14");
  assert.equal(shiftDay("2024-03-06", -6), "2024-02-29");
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
});

test("calendar labels preserve the selected date and disambiguate years", () => {
  assert.equal(formatDayRange("2026-12-01", "2026-12-20"), "1–20 Dec 2026");
  assert.equal(formatDayRange("2026-12-31", "2027-01-01"), "31 Dec 2026–1 Jan 2027");
  assert.equal(formatDayRange("2026-11-09", "2026-11-09"), "9 Nov 2026");
});
