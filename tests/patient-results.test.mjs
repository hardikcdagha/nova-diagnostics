import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The results helper is loaded on its own: its database client is never used here.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/supabase/patientClient") return { url: "data:text/javascript,export const patientSupabase = {};", shortCircuit: true };
    if (specifier.startsWith("@/")) return next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return next(specifier, context);
  },
});
const { displayValue, isNumeric } = await import("../src/lib/patientResults.ts");

const result = (over) => ({ result_type: "option", decimals: 1, value_text: null, value_num: null, ...over });

test("a number saved before the parameter became a picklist still shows", () => {
  for (const result_type of ["option", "text", "memo"]) {
    const old = result({ result_type, value_num: 6.5 });
    assert.equal(displayValue(old), "6.5");
    assert.equal(isNumeric(old), false);
  }
  assert.equal(displayValue(result({ value_num: 0 })), "0");
  assert.equal(displayValue(result({ value_num: "6.0" })), "6");
});

test("words, plain numbers and empty results read as before", () => {
  assert.equal(displayValue(result({ value_text: "Acidic" })), "Acidic");
  assert.equal(displayValue(result({ value_text: "Acidic", value_num: 6 })), "Acidic");
  assert.equal(displayValue(result({ result_type: "numeric", value_num: 150000, decimals: 0 })), "1,50,000");
  assert.equal(displayValue(result({ result_type: "calculated", value_num: 6, decimals: 1 })), "6.0");
  assert.equal(displayValue(result({})), "");
});
