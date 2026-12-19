"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Drawer, Input, Skeleton, useFeedback } from "@/components/ds";
import { changeOrderTests, loadOrderableTests, type VisitBundle } from "@/lib/lab/api";
import { rupees } from "@/lib/lab/logic";
import { testMatches } from "@/lib/lab/testSearch";
import type { LabTest } from "@/lib/lab/types";

type Added = { test: LabTest; price: string };

/** Add tests to an order already made, or take some off. The bill follows. */
export function ChangeTestsDrawer({
  bundle,
  hasResults,
  saveTyped,
  onClose,
  onSaved,
}: {
  bundle: VisitBundle;
  /** Whether a test (by its line on the order) has any result, typed or saved. */
  hasResults: (visitTestId: string) => boolean;
  /** Saves results typed on the page, which reloads after the change. */
  saveTyped: () => Promise<unknown>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast, confirm } = useFeedback();
  const [all, setAll] = useState<LabTest[] | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  const [picked, setAdded] = useState<Added[]>([]);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let gone = false;
    loadOrderableTests().then(
      (t) => {
        if (gone) return;
        setAll(t);
        requestAnimationFrame(() => search.current?.focus());
      },
      (e) => !gone && setErr(e instanceof Error ? e.message : "Couldn't load the test list."),
    );
    return () => {
      gone = true;
    };
  }, []);

  const on = bundle.tests.filter((t) => t.status !== "cancelled");
  const kept = on.filter((t) => !removed.includes(t.id));
  // After a save that stopped part-way, what did get on the order is listed there instead.
  const added = picked.filter((a) => !kept.some((k) => k.test_id === a.test.id));
  const taken = on.filter((t) => removed.includes(t.id));
  const typed = q.trim();
  const hits = typed && all ? all.filter((t) => testMatches(t, typed) && !added.some((a) => a.test.id === t.id) && !kept.some((k) => k.test_id === t.id)).slice(0, 8) : [];
  const pickIdx = Math.min(active, hits.length - 1);

  const add = (t: LabTest) => {
    // Taken off a moment ago: put it back as it was.
    const back = on.find((x) => x.test_id === t.id);
    if (back) setRemoved((l) => l.filter((x) => x !== back.id));
    else setAdded((l) => [...l, { test: t, price: String(Number(t.price_inr)) }]);
    setQ("");
    setActive(0);
    setErr("");
    search.current?.focus();
  };

  const subtotal = kept.reduce((s, t) => s + Number(t.price_inr), 0) + added.reduce((s, a) => s + (Number(a.price) || 0), 0);
  const discount = Math.min(Number(bundle.invoice?.discount_inr ?? 0), subtotal);
  const total = subtotal - discount;
  const paid = bundle.payments.reduce((s, p) => s + Number(p.amount_inr), 0);
  const due = total - paid;
  // Also true when an earlier save changed the tests but not the bill.
  const changed = taken.length > 0 || added.length > 0 || (bundle.invoice != null && Number(bundle.invoice.subtotal_inr) !== subtotal);
  const released = Boolean(bundle.visit.report_id);

  const save = async () => {
    setErr("");
    if (!kept.length && !added.length) return setErr("An order needs at least one test. To drop the whole order, use Cancel visit.");
    const bad = added.find((a) => a.price.trim() === "" || Number.isNaN(Number(a.price)));
    if (bad) return setErr(`Enter the price of ${bad.test.name}. Type 0 if it's free.`);
    const losing = taken.filter((t) => hasResults(t.id));
    if (losing.length) {
      const ok = await confirm({
        title: `Remove ${losing.map((t) => t.test_name).join(", ")}?`,
        description: "Results are already entered for it. They come off this order and its report. Adding the same test again brings them back.",
        confirmLabel: "Remove",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await saveTyped();
      await changeOrderTests(bundle.visit.id, taken.map((t) => t.id), added.map((a) => ({ test_id: a.test.id, price_inr: Number(a.price) })));
      await onSaved();
      toast({
        tone: due < 0 ? "warning" : "success",
        title: "Tests changed",
        description: [due < 0 ? `${rupees(-due)} to give back: record the refund on the Bill tab.` : due > 0 ? `Bill is now ${rupees(total)}, ${rupees(due)} due.` : `Bill is now ${rupees(total)}.`, released ? "Publish again to update the report." : ""].filter(Boolean).join(" "),
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't change the tests.");
      // Show what is really saved, so saving again only does what's left.
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  const row = "flex items-center gap-3 px-4 py-2 text-sm";
  const iconButton = "grid size-8 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted";
  return (
    <Drawer
      open
      onClose={busy ? () => undefined : onClose}
      title="Change tests"
      subtitle={`${bundle.visit.lab_no} · ${bundle.visit.patient_name}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!changed} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        {released ? <Alert tone="info">This order&apos;s report is already published. The patient keeps seeing that report until you publish again.</Alert> : null}

        {all ? (
          <div>
            <Input
              ref={search}
              aria-label="Add a test"
              placeholder="Type a test, Enter to add"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (hits[pickIdx]) add(hits[pickIdx]);
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive(Math.max(0, Math.min(hits.length - 1, pickIdx + (e.key === "ArrowDown" ? 1 : -1))));
                }
              }}
            />
            {typed ? (
              hits.length ? (
                <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                  {hits.map((t, i) => (
                    <li key={t.id}>
                      {/* Tab goes from the box to the next box; Enter or a click adds a test. */}
                      <button type="button" tabIndex={-1} onClick={() => add(t)} className={`${row} w-full text-left ${i === pickIdx ? "bg-surface-muted" : "hover:bg-surface-muted"}`}>
                        <Plus className="size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium text-fg">{t.name}</span>
                          {t.container || t.sample_type ? <span className="block text-xs text-fg-subtle">{t.container || t.sample_type}</span> : null}
                        </span>
                        <span className="tabular">{rupees(Number(t.price_inr))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-fg-subtle">No other test matches “{typed}”.</p>
              )
            ) : null}
          </div>
        ) : err ? null : (
          <Skeleton className="h-10 w-full" />
        )}

        <ul className="divide-y divide-line rounded-lg border border-line" aria-label="Tests on this order">
          {on.map((t) => {
            const off = removed.includes(t.id);
            return (
              <li key={t.id} className={row}>
                <span className={`min-w-0 flex-1 font-medium ${off ? "text-fg-subtle line-through" : "text-fg"}`}>{t.test_name}</span>
                <span className={`tabular ${off ? "text-fg-subtle line-through" : ""}`}>{rupees(Number(t.price_inr))}</span>
                <button type="button" title={off ? "Keep it" : "Remove"} aria-label={`${off ? "Keep" : "Remove"} ${t.test_name}`} onClick={() => setRemoved((l) => (off ? l.filter((x) => x !== t.id) : [...l, t.id]))} className={`${iconButton} ${off ? "hover:text-fg" : "hover:text-danger"}`}>
                  {off ? <RotateCcw className="size-4" /> : <Trash2 className="size-4" />}
                </button>
              </li>
            );
          })}
          {added.map((a) => (
            <li key={a.test.id} className={row}>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-medium text-fg">
                {a.test.name} <Badge tone="success">New</Badge>
              </span>
              <span className="flex items-center gap-1">
                ₹
                <span className="w-20">
                  <Input aria-label={`Price of ${a.test.name}`} inputMode="decimal" className="h-8 min-h-8 py-1 text-right" value={a.price} onChange={(e) => setAdded((l) => l.map((x) => (x.test.id === a.test.id ? { ...x, price: e.target.value.replace(/[^\d.]/g, "") } : x)))} />
                </span>
              </span>
              <button type="button" title="Remove" aria-label={`Remove ${a.test.name}`} onClick={() => setAdded((l) => l.filter((x) => x.test.id !== a.test.id))} className={`${iconButton} hover:text-danger`}>
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>

        {bundle.invoice ? (
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 px-4 text-sm">
            {discount ? (
              <>
                <dt className="text-fg-muted">Discount</dt>
                <dd className="text-right tabular">-{rupees(discount)}</dd>
              </>
            ) : null}
            <dt className="font-semibold text-fg">New total</dt>
            <dd className="text-right font-semibold tabular text-fg">{rupees(total)}</dd>
            <dt className="text-fg-muted">Paid</dt>
            <dd className="text-right tabular">{rupees(paid)}</dd>
            <dt className={due ? "font-semibold text-danger" : "text-fg-muted"}>{due < 0 ? "To give back" : "Due"}</dt>
            <dd className={`text-right tabular ${due ? "font-semibold text-danger" : ""}`}>{rupees(Math.abs(due))}</dd>
          </dl>
        ) : null}
      </div>
    </Drawer>
  );
}
