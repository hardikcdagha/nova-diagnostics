type Payment = {
  amount_inr: number;
  mode: string;
  lab_invoices: { created_at: string } | null;
};
type Invoice = {
  id: string;
  total_inr: number;
  discount_inr: number;
  bill_to: string;
  lab_visits: { status: string } | null;
};

/** Payment dates determine cash flow. Invoice dates determine sales and current outstanding balances. */
export function financeTotals(pays: Payment[], bills: Invoice[], balances: Record<string, number>, start: string) {
  const paise = (n: number) => Math.round(Number(n) * 100);
  const byMode: Record<string, number> = {};
  let received = 0, refunds = 0, oldDues = 0;
  for (const pay of pays) {
    const amount = paise(pay.amount_inr);
    byMode[pay.mode] = (byMode[pay.mode] ?? 0) + amount;
    if (amount < 0) refunds -= amount;
    else {
      received += amount;
      if (pay.lab_invoices && Date.parse(pay.lab_invoices.created_at) < Date.parse(start)) oldDues += amount;
    }
  }
  const live = bills.filter((bill) => bill.lab_visits?.status !== "cancelled");
  const complete = live.every((bill) => Number.isFinite(balances[bill.id]));
  return {
    byMode: Object.fromEntries(Object.entries(byMode).map(([mode, amount]) => [mode, amount / 100])),
    received: received / 100,
    refunds: refunds / 100,
    net: (received - refunds) / 100,
    oldDues: oldDues / 100,
    billed: live.reduce((n, b) => n + paise(b.total_inr), 0) / 100,
    discount: live.reduce((n, b) => n + paise(b.discount_inr), 0) / 100,
    onAccount: live.reduce((n, b) => n + (b.bill_to === "account" ? paise(b.total_inr) : 0), 0) / 100,
    due: complete ? live.reduce((n, b) => n + Math.max(0, paise(balances[b.id])), 0) / 100 : null,
    refundDue: complete ? live.reduce((n, b) => n + Math.max(0, -paise(balances[b.id])), 0) / 100 : null,
    count: live.length,
  };
}

/** Read in stable order and refuse to report partial totals if the result count changes. */
export async function financePages<T>(page: (first: number, last: number) => PromiseLike<{
  data: unknown; count: number | null; error: { message: string } | null;
}>) {
  const rows: T[] = [];
  let expected: number | null = null;
  do {
    const result = await page(rows.length, rows.length + 499);
    if (result.error) throw new Error("Couldn’t load finance records. Refresh to try again.");
    const batch = (result.data ?? []) as T[];
    expected ??= result.count;
    if (expected == null || result.count !== expected || (!batch.length && rows.length < expected)) {
      throw new Error("The list changed while loading. Refresh for complete totals.");
    }
    rows.push(...batch);
  } while (rows.length < expected);
  return rows;
}
