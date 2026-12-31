"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Printer, RefreshCw } from "lucide-react";
import { Alert, Button, Card, Checkbox, EmptyState, Input, Segmented, Select, Skeleton } from "@/components/ds";
import { explain, LabError } from "@/lib/lab/api";
import { formatAge } from "@/lib/lab/logic";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { todayIST } from "@/lib/staff";

type Row = {
  id: string;
  lab_no: string;
  patient_name: string;
  age_years: number | null;
  age_months: number | null;
  age_days: number | null;
  sex: string;
  priority: "routine" | "urgent";
  created_at: string;
  collected_at: string | null;
  lab_results: Array<{ id: string; parameter_id: string; panel_id: string | null; status: string; position: number; visit_test_id: string }>;
};
type Param = { id: string; name: string; print_name: string | null; unit: string | null; department: string; result_type: string; sort_order: number };
type Panel = { id: string; name: string; department: string };

export default function WorksheetPage() {
  const [date, setDate] = useState(todayIST());
  const [rows, setRows] = useState<Row[]>([]);
  const [params, setParams] = useState<Record<string, Param>>({});
  const [panels, setPanels] = useState<Record<string, Panel>>({});
  const [dept, setDept] = useState("");
  const [show, setShow] = useState<"pending" | "all">("pending");
  const [collectedOnly, setCollectedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const res = await staffSupabase
        .from("lab_visits")
        .select("id, lab_no, patient_name, age_years, age_months, age_days, sex, priority, created_at, collected_at, lab_results(id, parameter_id, panel_id, status, position, visit_test_id)")
        .eq("visit_date", date)
        .neq("status", "cancelled")
        .order("lab_no");
      if (res.error) throw new LabError(explain(res.error, "Couldn't load the day's samples."));
      const visits = (res.data ?? []) as Row[];
      const pIds = [...new Set(visits.flatMap((v) => v.lab_results.map((r) => r.parameter_id)))];
      const panelIds = [...new Set(visits.flatMap((v) => v.lab_results.map((r) => r.panel_id).filter(Boolean)))] as string[];
      const [p, pn] = await Promise.all([
        pIds.length ? staffSupabase.from("lab_parameters").select("id, name, print_name, unit, department, result_type, sort_order").in("id", pIds) : Promise.resolve({ data: [], error: null }),
        panelIds.length ? staffSupabase.from("lab_panels").select("id, name, department").in("id", panelIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (id !== request.current) return;
      if (p.error || pn.error) throw new LabError("Couldn't load worksheet details.");
      setRows(visits);
      setParams(Object.fromEntries(((p.data ?? []) as Param[]).map((x) => [x.id, x])));
      setPanels(Object.fromEntries(((pn.data ?? []) as Panel[]).map((x) => [x.id, x])));
    } catch (e) {
      if (id !== request.current) return;
      setError(e instanceof Error ? e.message : "Couldn't load the worksheet.");
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [date]);
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const deptOf = useCallback((r: Row["lab_results"][number]) => (r.panel_id ? panels[r.panel_id]?.department : undefined) ?? params[r.parameter_id]?.department ?? "General", [panels, params]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((v) => v.lab_results.forEach((r) => set.add(deptOf(r))));
    return [...set].sort();
  }, [rows, deptOf]);
  const activeDept = dept && departments.includes(dept) ? dept : (departments[0] ?? "");

  const sheet = rows
    .filter((v) => !collectedOnly || v.collected_at)
    .map((v) => ({
      v,
      items: v.lab_results
        .filter((r) => deptOf(r) === activeDept && params[r.parameter_id]?.result_type !== "calculated")
        .filter((r) => show === "all" || r.status === "pending")
        .sort((a, b) => a.position - b.position),
    }))
    .filter((x) => x.items.length)
    .sort((a, b) => Number(b.v.priority === "urgent") - Number(a.v.priority === "urgent") || a.v.lab_no.localeCompare(b.v.lab_no, undefined, { numeric: true }));
  const total = sheet.reduce((n, x) => n + x.items.length, 0);

  const print = () => {
    document.body.classList.add("print-receipt");
    window.print();
    window.setTimeout(() => document.body.classList.remove("print-receipt"), 500);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Worksheets</h1>
          <p className="mt-1 text-sm text-fg-subtle">What each department needs to run, with space to write results.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
          <Button size="sm" icon={<Printer />} disabled={!total || loading || !!error} onClick={print}>
            Print worksheet
          </Button>
        </div>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-44 shrink-0">
          <Input type="date" aria-label="Date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value || todayIST())} />
        </div>
        {departments.length ? (
          <div className="w-56 shrink-0">
            <Select aria-label="Department" value={activeDept} onChange={(e) => setDept(e.target.value)}>
              {departments.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="shrink-0 whitespace-nowrap">
          <Segmented
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { value: "pending", label: "Still to do" },
              { value: "all", label: "Everything" },
            ]}
          />
        </div>
        <div className="shrink-0 whitespace-nowrap">
          <Checkbox id="ws-collected" checked={collectedOnly} onChange={(e) => setCollectedOnly(e.target.checked)} label="Samples collected only" />
        </div>
      </div>

      {error ? null : loading ? (
        <Skeleton className="h-72 w-full" />
      ) : !total ? (
        <Card padded={false}>
          <EmptyState icon={<ClipboardList />} title="Nothing to run" description={rows.length ? "Every result in this department is entered. Choose another department or show everything." : "No registrations on this day."} />
        </Card>
      ) : (
        <Card padded={false} className="overflow-hidden">
          <div id="print-area" className="bg-white p-5 text-black">
            <div className="flex items-baseline justify-between border-b border-black pb-2">
              <h2 className="text-lg font-bold">
                {activeDept} worksheet · {new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
              </h2>
              <span className="text-xs">
                {sheet.length} samples · {total} results · printed {new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}
              </span>
            </div>
            <table className="mt-2 w-full border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-black text-left">
                  <th className="py-1.5 pr-2">Lab no.</th>
                  <th className="py-1.5 pr-2">Patient</th>
                  <th className="py-1.5 pr-2">Test</th>
                  <th className="w-32 py-1.5 pr-2">Result</th>
                  <th className="py-1.5">Unit</th>
                </tr>
              </thead>
              <tbody>
                {sheet.map(({ v, items }) =>
                  items.map((r, i) => {
                    const p = params[r.parameter_id];
                    return (
                      <tr key={r.id} className={i === items.length - 1 ? "border-b border-gray-400" : ""}>
                        {i === 0 ? (
                          <>
                            <td rowSpan={items.length} className="py-1.5 pr-2 align-top font-mono font-bold">
                              {v.lab_no}
                              {v.priority === "urgent" ? <span className="block font-sans text-[10px] font-bold uppercase">Urgent</span> : null}
                            </td>
                            <td rowSpan={items.length} className="py-1.5 pr-2 align-top">
                              {v.patient_name}
                              <span className="block text-[11px]">
                                {[formatAge(v.age_years, v.age_months, v.age_days), v.sex].filter(Boolean).join(" / ")}
                              </span>
                            </td>
                          </>
                        ) : null}
                        <td className="py-1.5 pr-2">
                          {p?.print_name || p?.name}
                        </td>
                        <td className="py-1.5 pr-2">
                          <span className="block border-b border-dotted border-gray-500">&nbsp;</span>
                        </td>
                        <td className="py-1.5">{p?.unit}</td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
            <p className="mt-4 text-[11px]">Done by: ____________________ &nbsp;&nbsp; Checked by: ____________________</p>
          </div>
        </Card>
      )}
    </div>
  );
}
