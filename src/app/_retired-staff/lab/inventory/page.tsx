"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, CircleSlash, Clock, PackageCheck, PackagePlus, Plus, ShoppingCart, SlidersHorizontal, Trash2 } from "lucide-react";
import { Alert, Badge, Button, Card, Checkbox, Drawer, EmptyState, Field, Input, Segmented, Select, Skeleton, Table, TBody, TD, TH, THead, TR, Textarea, useFeedback } from "@/components/ds";
import { loadMaster, type Master } from "@/lib/lab/api";
import {
  ADJUST_REASONS,
  adjustStock,
  cancelOrder,
  loadInventory,
  loadItemHistory,
  packs,
  placeOrder,
  receiveStock,
  saveItem,
  stockStatus,
  type InvItem,
  type InvOrder,
  type InvRule,
  type InvStock,
} from "@/lib/lab/inventory";
import { rupees } from "@/lib/lab/logic";
import { todayIST } from "@/lib/staff";

type Filter = "all" | "attention" | "reagent" | "consumable";
type Panel = { kind: "item"; item: InvItem | null } | { kind: "receive"; stock: InvStock; order?: InvOrder } | { kind: "adjust"; stock: InvStock } | { kind: "order"; stock: InvStock } | { kind: "history"; stock: InvStock };

const STATUS_STYLE = {
  out: { tone: "danger" as const, icon: CircleSlash },
  low: { tone: "warning" as const, icon: AlertTriangle },
  expiring: { tone: "warning" as const, icon: Clock },
  ok: { tone: "success" as const, icon: CheckCircle2 },
  untracked: { tone: "neutral" as const, icon: PackagePlus },
};

export default function InventoryPage() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadInventory>> | null>(null);
  const [master, setMaster] = useState<Master | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [panel, setPanel] = useState<Panel | null>(null);

  const load = useCallback(async () => {
    try {
      const [inv, m] = await Promise.all([loadInventory(), loadMaster()]);
      setData(inv);
      setMaster(m);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load inventory.");
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const rows = useMemo(() => (data?.stock ?? []).map((s) => ({ s, status: stockStatus(s) })), [data]);
  const attention = rows.filter((r) => r.s.is_active && (r.status.key === "out" || r.status.key === "low" || r.status.key === "expiring"));
  const shown = rows.filter(({ s, status }) => {
    if (filter === "attention") return attention.some((a) => a.s.item_id === s.item_id) || status.key === "untracked";
    if (filter === "reagent") return ["reagent", "control", "calibrator", "kit"].includes(s.category);
    if (filter === "consumable") return s.category === "consumable" || s.category === "other";
    return true;
  });
  const itemById = (id: string) => data?.items.find((i) => i.id === id) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Inventory</h1>
          <p className="mt-1 text-sm text-fg-subtle">Reagents and consumables. Usage is counted automatically from results entered.</p>
        </div>
        <Button size="sm" icon={<Plus />} disabled={!data} onClick={() => setPanel({ kind: "item", item: null })}>
          New item
        </Button>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {data ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Items tracked" value={String(rows.filter((r) => r.s.is_active).length)} />
            <Tile label="Need attention" value={String(attention.length)} tone={attention.length ? "warning" : undefined} />
            <Tile label="Packs on order" value={packs(rows.reduce((n, r) => n + Number(r.s.on_order_packs), 0))} />
            <Tile label="Tests run this month" value={rows.reduce((n, r) => n + Number(r.s.month_runs), 0).toLocaleString("en-IN")} hint="Across all tracked items" />
          </div>

          {attention.length ? (
            <Alert tone="warning" title={`${attention.length} item${attention.length === 1 ? "" : "s"} need attention`}>
              {attention.map((a) => `${a.s.name} (${a.status.label.toLowerCase()})`).join(", ")}
            </Alert>
          ) : null}

          <Segmented<Filter>
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All", count: rows.length },
              { value: "attention", label: "Needs attention", count: attention.length },
              { value: "reagent", label: "Reagents and kits" },
              { value: "consumable", label: "Consumables" },
            ]}
          />

          <Card padded={false} className="overflow-hidden">
            {rows.length === 0 ? (
              <EmptyState
                icon={<PackagePlus />}
                title="No items yet"
                description="Add a reagent, say how many tests one pack covers, and link it to the tests that use it. Then enter your opening stock."
                action={
                  <Button icon={<Plus />} onClick={() => setPanel({ kind: "item", item: null })}>
                    Add the first item
                  </Button>
                }
              />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Item</TH>
                    <TH className="text-right">In stock</TH>
                    <TH className="text-right">Used this month</TH>
                    <TH className="text-right">Lasts</TH>
                    <TH className="text-right">This year</TH>
                    <TH>Status</TH>
                    <TH className="text-right">Actions</TH>
                  </tr>
                </THead>
                <TBody>
                  {shown.map(({ s, status }) => {
                    const st = STATUS_STYLE[status.key];
                    const Icon = st.icon;
                    return (
                      <TR key={s.item_id} className={!s.is_active ? "opacity-60" : undefined}>
                        <TD>
                          <button type="button" onClick={() => setPanel({ kind: "history", stock: s })} className="text-left font-medium text-fg hover:text-accent">
                            {s.name}
                          </button>
                          <span className="block text-xs text-fg-subtle">
                            {packs(s.units_per_pack)} {s.unit_label}s per {s.pack_label}
                          </span>
                        </TD>
                        <TD className="text-right tabular">
                          <span className="block font-semibold">
                            {packs(s.on_hand_packs)} {s.pack_label}s
                          </span>
                          <span className="block text-xs text-fg-subtle">
                            {packs(s.on_hand_units)} {s.unit_label}s
                          </span>
                        </TD>
                        <TD className="text-right tabular">
                          <span className="block">{Number(s.month_runs).toLocaleString("en-IN")} runs</span>
                          <span className="block text-xs text-fg-subtle">{packs(Number(s.month_units) / Number(s.units_per_pack))} {s.pack_label}s</span>
                        </TD>
                        <TD className="text-right tabular text-sm">{s.days_left != null ? `${s.days_left} days` : <span className="text-fg-subtle">-</span>}</TD>
                        <TD className="text-right tabular text-sm">
                          <span className="block">Bought {packs(s.received_this_year_packs)}</span>
                          <span className="block text-xs text-fg-subtle">Need ~{packs(s.yearly_packs_needed)}/yr</span>
                        </TD>
                        <TD>
                          <Badge tone={st.tone}>
                            <Icon className="size-3.5" aria-hidden="true" />
                            {status.label}
                          </Badge>
                          {s.on_order_packs > 0 ? <span className="mt-1 block text-xs text-fg-subtle">{packs(s.on_order_packs)} on order</span> : null}
                        </TD>
                        <TD className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="secondary" icon={<PackageCheck />} onClick={() => setPanel({ kind: "receive", stock: s })}>
                              Receive
                            </Button>
                            <Button size="sm" variant="ghost" icon={<ShoppingCart />} onClick={() => setPanel({ kind: "order", stock: s })} aria-label={`Order ${s.name}`} />
                            <Button size="sm" variant="ghost" icon={<SlidersHorizontal />} onClick={() => setPanel({ kind: "adjust", stock: s })} aria-label={`Adjust ${s.name}`} />
                          </div>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )}
          </Card>

          {data.openOrders.length ? (
            <Card padded={false}>
              <div className="border-b border-line px-5 py-3">
                <h2 className="font-semibold text-fg">Open orders</h2>
              </div>
              <ul className="divide-y divide-line">
                {data.openOrders.map((o) => {
                  const s = data.stock.find((x) => x.item_id === o.item_id);
                  return (
                    <li key={o.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm">
                        <b className="text-fg">{s?.name}</b> · {packs(o.packs)} {s?.pack_label}s · ordered {o.ordered_on}
                        {o.expected_on ? ` · expected ${o.expected_on}` : ""}
                        {o.supplier ? ` · ${o.supplier}` : ""}
                      </span>
                      <span className="flex gap-2">
                        {s ? (
                          <Button size="sm" variant="secondary" icon={<PackageCheck />} onClick={() => setPanel({ kind: "receive", stock: s, order: o })}>
                            Mark received
                          </Button>
                        ) : null}
                        <CancelOrder id={o.id} onDone={load} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ) : null}
        </>
      ) : !error ? (
        <Skeleton className="h-80 w-full" />
      ) : null}

      {panel?.kind === "item" && master ? <ItemDrawer master={master} item={panel.item} onClose={() => setPanel(null)} onSaved={load} /> : null}
      {panel?.kind === "receive" ? <ReceiveDrawer stock={panel.stock} order={panel.order} onClose={() => setPanel(null)} onSaved={load} /> : null}
      {panel?.kind === "adjust" ? <AdjustDrawer stock={panel.stock} onClose={() => setPanel(null)} onSaved={load} /> : null}
      {panel?.kind === "order" ? <OrderDrawer stock={panel.stock} supplier={itemById(panel.stock.item_id)?.supplier ?? ""} onClose={() => setPanel(null)} onSaved={load} /> : null}
      {panel?.kind === "history" ? (
        <HistoryDrawer stock={panel.stock} onClose={() => setPanel(null)} onEdit={() => setPanel({ kind: "item", item: itemById(panel.stock.item_id) })} />
      ) : null}
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warning" }) {
  return (
    <Card>
      <p className="text-sm text-fg-subtle">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular ${tone === "warning" ? "text-warning" : "text-fg"}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p> : null}
    </Card>
  );
}

function CancelOrder({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const { confirm, toast } = useFeedback();
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        if (!(await confirm({ title: "Cancel this order?", confirmLabel: "Cancel order", cancelLabel: "Keep it", tone: "danger" }))) return;
        try {
          await cancelOrder(id);
          await onDone();
        } catch (e) {
          toast({ tone: "danger", title: "Couldn't cancel", description: e instanceof Error ? e.message : undefined });
        }
      }}
    >
      Cancel
    </Button>
  );
}

function Footer({ onClose, onSave, busy, label = "Save" }: { onClose: () => void; onSave: () => void; busy: boolean; label?: string }) {
  return (
    <div className="flex justify-end gap-2">
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button loading={busy} onClick={onSave}>
        {label}
      </Button>
    </div>
  );
}

/* ---------- Item ---------- */

function ItemDrawer({ master, item, onClose, onSaved }: { master: Master; item: InvItem | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({
    name: item?.name ?? "",
    category: item?.category ?? "reagent",
    unit_label: item?.unit_label ?? "test",
    pack_label: item?.pack_label ?? "pack",
    units_per_pack: item ? String(Number(item.units_per_pack)) : "",
    overhead_pct: item ? String(Number(item.overhead_pct)) : "0",
    reorder_level_packs: item ? String(Number(item.reorder_level_packs)) : "1",
    lead_time_days: item ? String(item.lead_time_days) : "7",
    supplier: item?.supplier ?? "",
    manufacturer: item?.manufacturer ?? "",
    catalogue_no: item?.catalogue_no ?? "",
    storage: item?.storage ?? "",
    tracking_from: item?.tracking_from ?? todayIST(),
    is_active: item?.is_active ?? true,
    notes: item?.notes ?? "",
  });
  const [rules, setRules] = useState<InvRule[]>(item?.lab_inventory_rules ?? []);
  const [opening, setOpening] = useState("");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const options = [
    ...master.panels.map((p) => ({ label: `Panel · ${p.name}`, panel_id: p.id, parameter_id: null, test_id: null })),
    ...master.parameters.map((p) => ({ label: `Parameter · ${p.name}`, panel_id: null, parameter_id: p.id, test_id: null })),
    ...master.tests.map((t) => ({ label: `Billable test · ${t.name}`, panel_id: null, parameter_id: null, test_id: t.id })),
  ];
  const labelOf = (r: InvRule) =>
    r.panel_id
      ? `Panel · ${master.panels.find((p) => p.id === r.panel_id)?.name ?? "?"}`
      : r.parameter_id
        ? `Parameter · ${master.parameters.find((p) => p.id === r.parameter_id)?.name ?? "?"}`
        : `Billable test · ${master.tests.find((t) => t.id === r.test_id)?.name ?? "?"}`;
  const addRule = () => {
    const o = options.find((x) => x.label === pick);
    if (!o) return;
    setRules((l) => [...l, { panel_id: o.panel_id, parameter_id: o.parameter_id, test_id: o.test_id, units_per_run: 1 }]);
    setPick("");
  };

  const perPack = Number(f.units_per_pack);
  const save = async () => {
    setErr("");
    if (f.name.trim().length < 2) return setErr("Enter the item name.");
    if (!perPack || perPack <= 0) return setErr(`Enter how many ${f.unit_label}s one ${f.pack_label} gives.`);
    if (rules.some((r) => !(r.units_per_run > 0))) return setErr("Each usage line needs a number above 0.");
    setBusy(true);
    try {
      const id = await saveItem(
        {
          ...(item ? { id: item.id } : {}),
          name: f.name.trim(),
          category: f.category as InvItem["category"],
          unit_label: f.unit_label.trim() || "test",
          pack_label: f.pack_label.trim() || "pack",
          units_per_pack: perPack,
          overhead_pct: Math.max(0, Number(f.overhead_pct) || 0),
          reorder_level_packs: Math.max(0, Number(f.reorder_level_packs) || 0),
          lead_time_days: Math.max(0, Number(f.lead_time_days) || 0),
          supplier: f.supplier.trim() || null,
          manufacturer: f.manufacturer.trim() || null,
          catalogue_no: f.catalogue_no.trim() || null,
          storage: (f.storage || null) as InvItem["storage"],
          tracking_from: f.tracking_from || todayIST(),
          is_active: f.is_active,
          notes: f.notes.trim() || null,
        },
        rules,
      );
      if (!item && Number(opening) > 0) {
        await receiveStock({ item_id: id, packs: Number(opening), lot_no: null, expiry_date: null, cost_per_pack: null, supplier: null, invoice_no: null, order_id: null, is_opening: true, note: "Opening stock" });
      }
      await onSaved();
      toast({ tone: "success", title: "Item saved", description: f.name.trim() });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open onClose={onClose} width="lg" title={item ? item.name : "New inventory item"} footer={<Footer onClose={onClose} onSave={() => void save()} busy={busy} />}>
      <div className="flex flex-col gap-4">
        {err ? <Alert tone="danger">{err}</Alert> : null}
        <Field id="iv-name" label="Name">
          <Input id="iv-name" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. CBC diluent, Glucose reagent, EDTA tubes" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="iv-cat" label="Type">
            <Select id="iv-cat" value={f.category} onChange={(e) => set("category", e.target.value)}>
              <option value="reagent">Reagent</option>
              <option value="kit">Test kit</option>
              <option value="control">QC control</option>
              <option value="calibrator">Calibrator</option>
              <option value="consumable">Consumable (tubes, needles…)</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field id="iv-storage" label="Storage" optional>
            <Select id="iv-storage" value={f.storage} onChange={(e) => set("storage", e.target.value)}>
              <option value="">-</option>
              <option value="room">Room temperature</option>
              <option value="2-8C">Fridge, 2-8 °C</option>
              <option value="-20C">Freezer, -20 °C</option>
              <option value="other">Other</option>
            </Select>
          </Field>
        </div>

        <div className="rounded-lg border border-line p-4">
          <p className="text-sm font-semibold text-fg">How much is in one pack</p>
          <div className="mt-3 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-end gap-2 text-sm">
            <Field id="iv-ppack" label="One">
              <Input id="iv-ppack" value={f.pack_label} onChange={(e) => set("pack_label", e.target.value)} placeholder="packet" />
            </Field>
            <span className="pb-3 text-fg-subtle">gives</span>
            <Field id="iv-upp" label="How many">
              <Input id="iv-upp" inputMode="decimal" value={f.units_per_pack} onChange={(e) => set("units_per_pack", e.target.value.replace(/[^\d.]/g, ""))} placeholder="200" />
            </Field>
            <span className="pb-3 text-fg-subtle" aria-hidden="true" />
            <Field id="iv-unit" label="Of what">
              <Input id="iv-unit" value={f.unit_label} onChange={(e) => set("unit_label", e.target.value)} placeholder="test" />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field id="iv-over" label="Extra for QC, repeats (%)" hint="Added to each test's usage.">
              <Input id="iv-over" inputMode="decimal" value={f.overhead_pct} onChange={(e) => set("overhead_pct", e.target.value.replace(/[^\d.]/g, ""))} aria-describedby="iv-over-hint" />
            </Field>
            <Field id="iv-reorder" label={`Reorder at (${f.pack_label}s)`}>
              <Input id="iv-reorder" inputMode="decimal" value={f.reorder_level_packs} onChange={(e) => set("reorder_level_packs", e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field id="iv-lead" label="Delivery takes (days)">
              <Input id="iv-lead" inputMode="numeric" value={f.lead_time_days} onChange={(e) => set("lead_time_days", e.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
        </div>

        <div className="rounded-lg border border-line">
          <div className="border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-fg">Used by</p>
            <p className="text-xs text-fg-subtle">Each time a result is entered for one of these, stock goes down automatically.</p>
            <div className="mt-2 flex gap-2">
              <Input list="iv-opts" aria-label="Add a panel, parameter or test" placeholder="Type to find a panel, parameter or test" value={pick} onChange={(e) => setPick(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRule(); } }} className="h-9 min-h-9 py-1 text-sm" />
              <datalist id="iv-opts">
                {options.map((o) => (
                  <option key={o.label} value={o.label} />
                ))}
              </datalist>
              <Button size="sm" variant="secondary" icon={<Plus />} onClick={addRule} disabled={!options.some((o) => o.label === pick)}>
                Add
              </Button>
            </div>
          </div>
          {rules.length === 0 ? (
            <p className="px-4 py-3 text-sm text-fg-subtle">Not linked yet. Without a link, record usage with adjustments.</p>
          ) : (
            <ul className="divide-y divide-line">
              {rules.map((r, i) => (
                <li key={i} className="grid grid-cols-[1fr_auto_auto] items-center gap-2 px-4 py-2 text-sm">
                  <span>{labelOf(r)}</span>
                  <span className="flex items-center gap-1.5 text-xs text-fg-subtle">
                    uses
                    <Input aria-label="Units per run" inputMode="decimal" className="h-8 min-h-8 w-16 py-1 text-sm" value={String(r.units_per_run)} onChange={(e) => setRules((l) => l.map((x, j) => (j === i ? { ...x, units_per_run: Number(e.target.value.replace(/[^\d.]/g, "")) } : x)))} />
                    {f.unit_label}
                  </span>
                  <button type="button" aria-label="Remove" onClick={() => setRules((l) => l.filter((_, j) => j !== i))} className="grid size-8 place-items-center rounded-md text-fg-subtle hover:bg-surface-muted hover:text-danger">
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="iv-sup" label="Supplier" optional>
            <Input id="iv-sup" value={f.supplier} onChange={(e) => set("supplier", e.target.value)} />
          </Field>
          <Field id="iv-man" label="Manufacturer" optional>
            <Input id="iv-man" value={f.manufacturer} onChange={(e) => set("manufacturer", e.target.value)} />
          </Field>
          <Field id="iv-cat-no" label="Catalogue no." optional>
            <Input id="iv-cat-no" value={f.catalogue_no} onChange={(e) => set("catalogue_no", e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="iv-from" label="Count usage from" hint="Usage before this date is ignored. Set it to the day you enter opening stock.">
            <Input id="iv-from" type="date" value={f.tracking_from} onChange={(e) => set("tracking_from", e.target.value)} aria-describedby="iv-from-hint" />
          </Field>
          {!item ? (
            <Field id="iv-open" label={`Opening stock (${f.pack_label}s)`} optional hint="What's on the shelf today.">
              <Input id="iv-open" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value.replace(/[^\d.]/g, ""))} aria-describedby="iv-open-hint" />
            </Field>
          ) : null}
        </div>
        <Field id="iv-notes" label="Notes" optional>
          <Textarea id="iv-notes" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        <Checkbox id="iv-active" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} label="Active" />
      </div>
    </Drawer>
  );
}

/* ---------- Receive ---------- */

function ReceiveDrawer({ stock, order, onClose, onSaved }: { stock: InvStock; order?: InvOrder; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({ packs: order ? String(Number(order.packs)) : "", lot_no: "", expiry_date: "", cost_per_pack: "", supplier: order?.supplier ?? "", invoice_no: "", note: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const n = Number(f.packs);
    if (!n || n <= 0) return toast({ tone: "warning", title: `Enter how many ${stock.pack_label}s arrived` });
    if (f.expiry_date && f.expiry_date < todayIST()) return toast({ tone: "warning", title: "That expiry date has passed" });
    setBusy(true);
    try {
      await receiveStock({
        item_id: stock.item_id,
        packs: n,
        lot_no: f.lot_no.trim() || null,
        expiry_date: f.expiry_date || null,
        cost_per_pack: f.cost_per_pack ? Number(f.cost_per_pack) : null,
        supplier: f.supplier.trim() || null,
        invoice_no: f.invoice_no.trim() || null,
        order_id: order?.id ?? null,
        is_opening: false,
        note: f.note.trim() || null,
      });
      await onSaved();
      toast({ tone: "success", title: "Stock added", description: `${n} ${stock.pack_label}s of ${stock.name}` });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open onClose={onClose} title={`Receive ${stock.name}`} subtitle={order ? `Against the order of ${packs(order.packs)}` : undefined} footer={<Footer onClose={onClose} onSave={() => void save()} busy={busy} label="Add to stock" />}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field id="rc-packs" label={`${stock.pack_label}s received`}>
            <Input id="rc-packs" inputMode="decimal" value={f.packs} onChange={(e) => set("packs", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field id="rc-cost" label={`Cost per ${stock.pack_label} (₹)`} optional>
            <Input id="rc-cost" inputMode="decimal" value={f.cost_per_pack} onChange={(e) => set("cost_per_pack", e.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
          <Field id="rc-lot" label="Lot / batch" optional>
            <Input id="rc-lot" value={f.lot_no} onChange={(e) => set("lot_no", e.target.value)} />
          </Field>
          <Field id="rc-exp" label="Expiry" optional>
            <Input id="rc-exp" type="date" value={f.expiry_date} onChange={(e) => set("expiry_date", e.target.value)} />
          </Field>
          <Field id="rc-sup" label="Supplier" optional>
            <Input id="rc-sup" value={f.supplier} onChange={(e) => set("supplier", e.target.value)} />
          </Field>
          <Field id="rc-inv" label="Invoice no." optional>
            <Input id="rc-inv" value={f.invoice_no} onChange={(e) => set("invoice_no", e.target.value)} />
          </Field>
        </div>
        {f.packs && f.cost_per_pack ? <p className="text-sm text-fg-muted">Total {rupees(Number(f.packs) * Number(f.cost_per_pack))}</p> : null}
        <Field id="rc-note" label="Note" optional>
          <Input id="rc-note" value={f.note} onChange={(e) => set("note", e.target.value)} />
        </Field>
      </div>
    </Drawer>
  );
}

/* ---------- Adjust ---------- */

function AdjustDrawer({ stock, onClose, onSaved }: { stock: InvStock; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [mode, setMode] = useState<"use" | "count">("use");
  const [units, setUnits] = useState("");
  const [reason, setReason] = useState("wastage");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const diff = counted === "" ? null : Math.round((Number(counted) * Number(stock.units_per_pack) - Number(stock.on_hand_units)) * 100) / 100;
  const save = async () => {
    let n: number;
    let r: string;
    if (mode === "use") {
      n = -Math.abs(Number(units));
      r = reason;
      if (!n) return toast({ tone: "warning", title: `Enter how many ${stock.unit_label}s` });
    } else {
      if (diff == null) return toast({ tone: "warning", title: `Enter the ${stock.pack_label}s you counted` });
      if (diff === 0) return toast({ tone: "info", title: "The count matches. Nothing to change." });
      n = diff;
      r = "count";
    }
    setBusy(true);
    try {
      await adjustStock(stock.item_id, n, r, note.trim() || null);
      await onSaved();
      toast({ tone: "success", title: "Stock adjusted" });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open onClose={onClose} title={`Adjust ${stock.name}`} subtitle={`System says ${packs(stock.on_hand_packs)} ${stock.pack_label}s (${packs(stock.on_hand_units)} ${stock.unit_label}s)`} footer={<Footer onClose={onClose} onSave={() => void save()} busy={busy} />}>
      <div className="flex flex-col gap-4">
        <Segmented
          label="Adjustment type"
          value={mode}
          onChange={setMode}
          options={[
            { value: "use", label: "Used or lost" },
            { value: "count", label: "Physical count" },
          ]}
        />
        {mode === "use" ? (
          <>
            <Field id="ad-units" label={`${stock.unit_label}s used or lost`}>
              <Input id="ad-units" inputMode="decimal" value={units} onChange={(e) => setUnits(e.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field id="ad-reason" label="Why">
              <Select id="ad-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
                {ADJUST_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : (
          <>
            <Field id="ad-count" label={`${stock.pack_label}s on the shelf now`} hint="Part packs are fine, e.g. 8.5">
              <Input id="ad-count" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^\d.]/g, ""))} aria-describedby="ad-count-hint" />
            </Field>
            {diff != null && diff !== 0 ? (
              <Alert tone={diff < 0 ? "warning" : "info"}>
                {diff < 0 ? "Less" : "More"} than expected by {packs(Math.abs(diff))} {stock.unit_label}s. Saving corrects the stock to your count.
              </Alert>
            ) : null}
          </>
        )}
        <Field id="ad-note" label="Note" optional>
          <Input id="ad-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Drawer>
  );
}

/* ---------- Order ---------- */

function OrderDrawer({ stock, supplier, onClose, onSaved }: { stock: InvStock; supplier: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useFeedback();
  const suggestion = Math.max(1, Math.ceil(Number(stock.reorder_level_packs) * 2 - Number(stock.on_hand_packs) - Number(stock.on_order_packs)));
  const [n, setN] = useState(String(suggestion));
  const [sup, setSup] = useState(supplier);
  const [expected, setExpected] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!(Number(n) > 0)) return toast({ tone: "warning", title: "Enter how many to order" });
    setBusy(true);
    try {
      await placeOrder(stock.item_id, Number(n), sup.trim() || null, expected || null, note.trim() || null);
      await onSaved();
      toast({ tone: "success", title: "Order recorded" });
      onClose();
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Drawer open onClose={onClose} title={`Order ${stock.name}`} subtitle={`In stock ${packs(stock.on_hand_packs)}, on order ${packs(stock.on_order_packs)}, about ${packs(stock.yearly_packs_needed)} a year`} footer={<Footer onClose={onClose} onSave={() => void save()} busy={busy} label="Record order" />}>
      <div className="flex flex-col gap-4">
        <Field id="or-n" label={`${stock.pack_label}s`} hint={`Suggested: ${suggestion}, enough to reach twice the reorder level.`}>
          <Input id="or-n" inputMode="decimal" value={n} onChange={(e) => setN(e.target.value.replace(/[^\d.]/g, ""))} aria-describedby="or-n-hint" />
        </Field>
        <Field id="or-sup" label="Supplier" optional>
          <Input id="or-sup" value={sup} onChange={(e) => setSup(e.target.value)} />
        </Field>
        <Field id="or-exp" label="Expected on" optional>
          <Input id="or-exp" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field id="or-note" label="Note" optional>
          <Input id="or-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-fg-subtle">This records the order for planning. Stock goes up when you mark it received.</p>
      </div>
    </Drawer>
  );
}

/* ---------- History ---------- */

function HistoryDrawer({ stock, onClose, onEdit }: { stock: InvStock; onClose: () => void; onEdit: () => void }) {
  const [h, setH] = useState<Awaited<ReturnType<typeof loadItemHistory>> | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    void loadItemHistory(stock.item_id)
      .then(setH)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Couldn't load history."));
  }, [stock.item_id]);
  const maxRuns = Math.max(1, ...(h?.usage ?? []).map((u) => Number(u.runs)));
  const days = [...(h?.usage ?? [])].reverse().slice(-30);
  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={stock.name}
      subtitle={`${packs(stock.on_hand_packs)} ${stock.pack_label}s in stock · tracking since ${stock.tracking_from}`}
      footer={
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onEdit}>
            Edit item
          </Button>
        </div>
      }
    >
      {err ? <Alert tone="danger">{err}</Alert> : !h ? (
        <Skeleton className="h-60 w-full" />
      ) : (
        <div className="flex flex-col gap-6">
          <section>
            <h3 className="text-sm font-semibold text-fg">Daily runs, last 30 days with use</h3>
            {days.length ? (
              <div className="mt-3 flex h-28 items-end gap-[2px]" role="img" aria-label={`Daily runs: ${days.map((d) => `${d.day} ${d.runs}`).join(", ")}`}>
                {days.map((d) => (
                  <div key={d.day} className="group relative flex h-full flex-1 items-end">
                    <div className="w-full rounded-t-[4px] bg-accent/80 group-hover:bg-accent" style={{ height: `${(Number(d.runs) / maxRuns) * 100}%` }} />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink-900 px-2 py-1 text-xs text-white group-hover:block">
                      {d.day}: {d.runs} runs
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-fg-subtle">No usage yet. It appears as results are entered for linked tests.</p>
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold text-fg">Stock received</h3>
            {h.receipts.length ? (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-sm">
                {h.receipts.map((r) => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                    <span>
                      {r.received_on} · {packs(r.packs)} {stock.pack_label}s{r.is_opening ? " (opening)" : ""}
                      {r.lot_no ? ` · lot ${r.lot_no}` : ""}
                    </span>
                    <span className="text-fg-subtle">
                      {r.expiry_date ? `exp ${r.expiry_date}` : ""}
                      {r.cost_per_pack != null ? ` · ${rupees(Number(r.cost_per_pack))}/${stock.pack_label}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-fg-subtle">Nothing received yet.</p>
            )}
          </section>
          <section>
            <h3 className="text-sm font-semibold text-fg">Adjustments</h3>
            {h.adjustments.length ? (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-sm">
                {h.adjustments.map((a) => (
                  <li key={a.id} className="flex justify-between gap-2 px-3 py-2">
                    <span>
                      {a.happened_on} · {a.reason === "count" ? "Physical count" : (ADJUST_REASONS.find((r) => r.value === a.reason)?.label ?? a.reason)}
                      {a.note ? ` · ${a.note}` : ""}
                    </span>
                    <span className="tabular">
                      {Number(a.units) > 0 ? "+" : ""}
                      {packs(a.units)} {stock.unit_label}s
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-fg-subtle">No adjustments.</p>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}
