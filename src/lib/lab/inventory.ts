/**
 * Nova Lab inventory: items, usage rules, stock in, adjustments, orders.
 * Stock figures come from the lab_inventory_stock view, so usage is always
 * worked out from results actually entered.
 */
import { istDay } from "@/lib/format";
import { staffSupabase as db } from "@/lib/supabase/staffClient";
import { LabError, explain } from "./api";

export type InvCategory = "reagent" | "control" | "calibrator" | "consumable" | "kit" | "other";

export type InvItem = {
  id: string;
  name: string;
  category: InvCategory;
  unit_label: string;
  pack_label: string;
  units_per_pack: number;
  overhead_pct: number;
  reorder_level_packs: number;
  lead_time_days: number;
  supplier: string | null;
  manufacturer: string | null;
  catalogue_no: string | null;
  storage: "room" | "2-8C" | "-20C" | "other" | null;
  tracking_from: string;
  is_active: boolean;
  notes: string | null;
  lab_inventory_rules?: InvRule[];
};

export type InvRule = { id?: string; panel_id: string | null; parameter_id: string | null; test_id: string | null; units_per_run: number };

export type InvStock = {
  item_id: string;
  name: string;
  category: InvCategory;
  unit_label: string;
  pack_label: string;
  units_per_pack: number;
  reorder_level_packs: number;
  lead_time_days: number;
  is_active: boolean;
  tracking_from: string;
  received_units: number;
  auto_used_units: number;
  auto_runs: number;
  adjusted_units: number;
  on_hand_units: number;
  on_hand_packs: number;
  month_units: number;
  month_runs: number;
  avg_daily_units: number;
  days_left: number | null;
  yearly_packs_needed: number;
  on_order_packs: number;
  received_this_year_packs: number;
  next_expiry: string | null;
};

export type InvReceipt = {
  id: string;
  item_id: string;
  packs: number;
  lot_no: string | null;
  expiry_date: string | null;
  cost_per_pack: number | null;
  supplier: string | null;
  invoice_no: string | null;
  order_id: string | null;
  is_opening: boolean;
  received_on: string;
  note: string | null;
};

export type InvAdjustment = { id: string; item_id: string; units: number; reason: string; note: string | null; happened_on: string };
export type InvOrder = { id: string; item_id: string; packs: number; supplier: string | null; ordered_on: string; expected_on: string | null; status: "ordered" | "received" | "cancelled"; note: string | null };

export const ADJUST_REASONS: Array<{ value: string; label: string }> = [
  { value: "wastage", label: "Wasted or spilled" },
  { value: "expired", label: "Expired, thrown away" },
  { value: "qc", label: "Extra QC runs" },
  { value: "calibration", label: "Calibration" },
  { value: "repeat", label: "Repeat tests" },
  { value: "breakage", label: "Broken or damaged" },
  { value: "manual_use", label: "Used outside a test" },
  { value: "other", label: "Other" },
];

function must<T>(res: { data: T | null; error: { message?: string; code?: string } | null }, fallback: string): T {
  if (res.error) {
    console.error("[inventory]", res.error.message);
    throw new LabError(explain(res.error, fallback));
  }
  return res.data as T;
}

export async function loadInventory() {
  const [items, stock, orders] = await Promise.all([
    db.from("lab_inventory_items").select("*, lab_inventory_rules(id, panel_id, parameter_id, test_id, units_per_run)").order("name"),
    db.from("lab_inventory_stock").select("*").order("name"),
    db.from("lab_inventory_orders").select("*").eq("status", "ordered").order("ordered_on"),
  ]);
  return {
    items: must(items, "Couldn't load inventory items.") as InvItem[],
    stock: must(stock, "Couldn't work out stock.") as InvStock[],
    openOrders: must(orders, "Couldn't load orders.") as InvOrder[],
  };
}

export async function loadItemHistory(itemId: string) {
  const [receipts, adjustments, orders, usage] = await Promise.all([
    db.from("lab_inventory_receipts").select("*").eq("item_id", itemId).order("received_on", { ascending: false }).limit(50),
    db.from("lab_inventory_adjustments").select("*").eq("item_id", itemId).order("happened_on", { ascending: false }).limit(50),
    db.from("lab_inventory_orders").select("*").eq("item_id", itemId).order("ordered_on", { ascending: false }).limit(50),
    db.from("lab_inventory_daily_usage").select("day, runs, units").eq("item_id", itemId).order("day", { ascending: false }).limit(60),
  ]);
  return {
    receipts: must(receipts, "Couldn't load stock received.") as InvReceipt[],
    adjustments: must(adjustments, "Couldn't load adjustments.") as InvAdjustment[],
    orders: must(orders, "Couldn't load orders.") as InvOrder[],
    usage: must(usage, "Couldn't load usage.") as Array<{ day: string; runs: number; units: number }>,
  };
}

export async function saveItem(item: Partial<InvItem> & { name: string; units_per_pack: number }, rules: InvRule[]) {
  const { lab_inventory_rules: _r, ...row } = item;
  void _r;
  const saved = must(await db.from("lab_inventory_items").upsert(row, { onConflict: "id" }).select("id").single(), "Couldn't save the item.") as { id: string };
  must(await db.from("lab_inventory_rules").delete().eq("item_id", saved.id), "Couldn't update what uses this item.");
  if (rules.length) {
    must(
      await db.from("lab_inventory_rules").insert(rules.map((r) => ({ item_id: saved.id, panel_id: r.panel_id, parameter_id: r.parameter_id, test_id: r.test_id, units_per_run: r.units_per_run }))),
      "Couldn't save what uses this item.",
    );
  }
  return saved.id;
}

export async function receiveStock(r: Omit<InvReceipt, "id" | "received_on"> & { received_on?: string }) {
  must(await db.from("lab_inventory_receipts").insert(r), "Couldn't record the stock received.");
  if (r.order_id) must(await db.from("lab_inventory_orders").update({ status: "received" }).eq("id", r.order_id), "Stock saved, but the order wasn't marked received.");
}

export async function adjustStock(itemId: string, units: number, reason: string, note: string | null) {
  must(await db.from("lab_inventory_adjustments").insert({ item_id: itemId, units, reason, note }), "Couldn't record the adjustment.");
}

export async function placeOrder(itemId: string, packs: number, supplier: string | null, expected_on: string | null, note: string | null) {
  must(await db.from("lab_inventory_orders").insert({ item_id: itemId, packs, supplier, expected_on, note }), "Couldn't record the order.");
}

export async function cancelOrder(id: string) {
  must(await db.from("lab_inventory_orders").update({ status: "cancelled" }).eq("id", id), "Couldn't cancel the order.");
}

/** Stock status, worst first. Always shown with a word, never colour alone. */
export function stockStatus(s: InvStock, today = new Date()): { key: "out" | "low" | "expiring" | "ok" | "untracked"; label: string } {
  if (s.received_units === 0 && s.auto_runs === 0) return { key: "untracked", label: "No stock entered" };
  if (s.on_hand_units <= 0) return { key: "out", label: "Out of stock" };
  const lowByLevel = s.on_hand_packs <= s.reorder_level_packs;
  const lowByTime = s.days_left != null && s.days_left <= s.lead_time_days + 7;
  if (lowByLevel || lowByTime) return { key: "low", label: s.on_order_packs > 0 ? "Low, on order" : "Reorder now" };
  if (s.next_expiry) {
    const days = (Date.parse(s.next_expiry) - Date.parse(istDay(today))) / 86_400_000;
    if (days <= 30) return { key: "expiring", label: `Expires in ${Math.max(0, Math.ceil(days))} days` };
  }
  return { key: "ok", label: "In stock" };
}

export function packs(n: number) {
  return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
}
