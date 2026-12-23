import assert from "node:assert/strict";
import test from "node:test";
import { groupDigits, parseNumeric, ungroupDigits } from "../src/lib/lab/logic.ts";

test("a count reads with Indian commas at every length", () => {
  const typed = ["2", "20", "200", "2,000", "20,000", "2,00,000", "20,00,000", "2,00,00,000"];
  assert.deepEqual(typed.map((x) => groupDigits(x.replace(/,/g, ""))), typed);
  assert.equal(groupDigits("2,000,00"), "2,00,000");
  assert.equal(groupDigits("<150000"), "<1,50,000");
  assert.equal(groupDigits("150000.5"), "1,50,000.5");
  assert.equal(groupDigits(""), "");
});

test("words are left alone", () => {
  for (const text of ["Clumped, adequate", "2 lakh", "-", "150000-200000"]) {
    assert.equal(groupDigits(text), text);
    assert.equal(ungroupDigits(text), text);
  }
});

test("the plain number is what gets saved", () => {
  for (const text of ["2,00,000", "1,50,000.5", "<50,000"]) {
    assert.equal(ungroupDigits(text), text.replace(/,/g, ""));
    assert.equal(parseNumeric(ungroupDigits(text)), parseNumeric(text));
  }
});
