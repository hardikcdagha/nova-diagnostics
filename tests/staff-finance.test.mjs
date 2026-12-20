import assert from "node:assert/strict";
import test from "node:test";
import { financePages, financeTotals } from "../src/lib/lab/finance.ts";
import { indiaWindow, lastDayOfMonth } from "../src/lib/format.ts";

test("finance periods include the last day in India and stop at the following midnight", () => {
  assert.deepEqual(indiaWindow("2026-12-01", "2026-12-31"), {
    start: "2026-11-30T18:30:00.000Z",
    end: "2026-12-31T18:30:00.000Z",
  });
  assert.equal(lastDayOfMonth("2024-02"), "2024-02-29");
  assert.equal(lastDayOfMonth("2025-02"), "2025-02-28");
});

const bill = { id: "a", total_inr: 90, discount_inr: 10, bill_to: "patient", lab_visits: { status: "registered" } };
test("receipts, earlier collections, refunds and cancelled bills remain separate", () => {
  const { start } = indiaWindow("2026-12-01", "2026-12-31");
  const pay = { mode: "cash", amount_inr: 100, lab_invoices: { created_at: start } };
  const totals = financeTotals(
    [pay, { ...pay, amount_inr: -10 }, { ...pay, mode: "upi", amount_inr: 5.25, lab_invoices: { created_at: "2026-11-30T18:29:59Z" } }],
    [bill, { ...bill, id: "b", lab_visits: { status: "cancelled" } }], { a: 0 }, start,
  );
  assert.deepEqual(totals, {
    net: 95.25, received: 105.25, refunds: 10, oldDues: 5.25, billed: 90, discount: 10,
    byMode: { cash: 90, upi: 5.25 }, onAccount: 0, count: 1, due: 0, refundDue: 0,
  });
});

test("an overpayment cannot reduce another bill's dues, unknown is not zero", () => {
  const bills = [bill, { ...bill, id: "b" }];
  const known = financeTotals([], bills, { a: -20, b: 50 }, "2026-12-01");
  assert.equal(known.due, 50);
  assert.equal(known.refundDue, 20);
  assert.equal(financeTotals([], bills, { a: 0 }, "2026-12-01").due, null);
});

test("a busy month spans multiple pages, interrupted reads do not return partial totals", async () => {
  const values = Array.from({ length: 1312 }, (_, i) => i);
  const rows = await financePages(async (a, b) => ({ data: values.slice(a, b + 1), count: values.length, error: null }));
  assert.deepEqual(rows, values);
  await assert.rejects(financePages(async () => ({ data: [], count: 15, error: null })));
  await assert.rejects(financePages(async (a) => ({ data: [0], count: a ? 3 : 2, error: null })));
});
