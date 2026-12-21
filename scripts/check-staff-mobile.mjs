// Resolve staff suggestions, historic reports and the new-order form without patient data.
import ts from "typescript";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
const prior = "9000000001",
  mobile = "9000000002";
const now = "2026-12-01";
const chart = {
  id: "one",
  full_name: "Mrs. Sample Parent",
  gender: "female",
  date_of_birth: "1965-02-03",
  email: "parent@example.invalid",
  mobile,
  family_mobile_changed_at: now,
  created_at: now,
};
const relative = {
  ...chart,
  id: "two",
  full_name: "Second Person",
  email: "other@example.invalid",
  family_mobile_changed_at: null,
};
const visit = {
  id: "visit",
  patient_id: chart.id,
  patient_name: "Sample Parent",
  mobile: prior,
  sex: "female",
  date_of_birth: chart.date_of_birth,
  visit_date: now,
  current_chart: chart,
};
const report = {
  id: "report",
  patient_id: chart.id,
  patient_name: visit.patient_name,
  patient_mobile: prior,
  report_date: now,
  current_chart: chart,
};
const db = {
  rpc: async () => ({ data: [{ ...chart, id: "profile", online: true, mobile: prior }] }),
  from(table) {
    const data = table === "patients" ? [chart, relative] : table === "lab_visits" ? [visit] : [];
    return {
      data,
      select() {
        return this;
      },
      order() {
        return this;
      },
      eq() {
        return this;
      },
      limit() {
        return this;
      },
      or() {
        return this;
      },
      maybeSingle: () => ({ data: data[0] }),
    };
  },
};
const api = {};
runInNewContext(
  ts.transpileModule(readFileSync("src/lib/lab/people.ts", "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText,
  {
    exports: api,
    URLSearchParams,
    require: () => ({ staffSupabase: db, istDay: (s) => s, formatAge: () => "61 Y" }),
  },
);
const { records } = await api.loadOtherSources("Sample");
assert.equal(records.length, 2);
const results = api.mergeQuick([visit], [report], records);
assert.equal(results.length, 2);
const selected = results.find((x) => x.key === "patient:one");
assert.equal(selected.mobile, mobile);
assert.equal(selected.visits, 1);
assert.equal(selected.reports, 1);
const form = await api.loadPerson(selected);
assert.equal(form.patientId, "one");
assert.equal(form.mobile, mobile);
assert.equal(form.email, chart.email);
assert.equal(visit.mobile, prior);
assert.equal(report.patient_mobile, prior);
assert.equal(api.currentContact(chart, "two", visit.patient_name, prior).record, null);
assert.equal(api.currentContact(chart, "one", relative.full_name, prior).record, null);
assert.equal(api.currentContact(chart, "one", visit.patient_name, prior, "1980-01-01").record, null);
console.log(
  "PASS staff suggestions, current mobile on repeat order, separate shared phone, preserved history and conflicting demographics.",
);
