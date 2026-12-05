// Typed-in suggestions for free-text results (the CBC peripheral smear rows).
// Shared by all staff in lab_parameter_suggestions, one list per parameter,
// most-used first. A value is learned when a result is saved with it.

import { staffSupabase as db } from "@/lib/supabase/staffClient";
import type { LabParameter } from "./types";

const SUGGEST_CODES = ["PS_WBC", "PS_RBC", "PS_PLT"];
const SUGGEST_NAMES = ["abnormalities of leucocytes", "abnormalities of erythrocytes", "platelets on smear"];
/** Always offered, even before the migration is applied or if loading fails. */
const SEED = ["Normal"];

export function hasSuggestions(p: Pick<LabParameter, "code" | "name" | "result_type">) {
  return p.result_type === "text" && (SUGGEST_CODES.includes(p.code) || SUGGEST_NAMES.includes(p.name.trim().toLowerCase()));
}

const key = (s: string) => s.trim().toLowerCase();

/** Adds a value unless the list already has it (ignoring case and spaces). */
export function addSuggestion(list: string[], value: string) {
  const v = value.trim();
  if (!v || list.some((x) => key(x) === key(v))) return list;
  return [...list, v];
}

export async function loadSuggestions(parameterIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = Object.fromEntries(parameterIds.map((id) => [id, [...SEED]]));
  if (!parameterIds.length) return out;
  const { data, error } = await db
    .from("lab_parameter_suggestions")
    .select("parameter_id, value")
    .in("parameter_id", parameterIds)
    .order("use_count", { ascending: false })
    .order("value");
  if (error) return out;
  const loaded: Record<string, string[]> = {};
  for (const row of (data ?? []) as Array<{ parameter_id: string; value: string }>) {
    loaded[row.parameter_id] = addSuggestion(loaded[row.parameter_id] ?? [], row.value);
  }
  for (const id of parameterIds) out[id] = SEED.reduce(addSuggestion, loaded[id] ?? []);
  return out;
}

/** Records values from saved results. Never throws: a result is saved even if learning fails. */
export async function learnSuggestions(items: Array<{ parameter_id: string; value: string }>) {
  const clean = items.map((x) => ({ parameter_id: x.parameter_id, value: x.value.trim() })).filter((x) => x.value && x.value.length <= 200);
  if (!clean.length) return;
  try {
    const { error } = await db.rpc("lab_learn_suggestions", { p_items: clean });
    if (error) console.warn("Couldn't store result suggestions:", error.message);
  } catch (e) {
    console.warn("Couldn't store result suggestions:", e);
  }
}
