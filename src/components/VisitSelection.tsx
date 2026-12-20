"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

function useVisitState() {
  const [selected, setSelected] = useState<string[]>([]);
  const [compare, setCompare] = useState<string[]>([]);
  const [filters, setFilters] = useState<Record<string, {query: string; category: string}>>({});
  return { selected, setSelected, compare, setCompare, filters, setFilters };
}

const VisitContext = createContext<ReturnType<typeof useVisitState> | null>(null);

// Keep choices during navigation without storing searches or patient details on disk.
export function VisitSelection({ children }: { children: ReactNode }) {
  const visit = useVisitState();
  return <VisitContext.Provider value={visit}>{children}</VisitContext.Provider>;
}

export function useVisit() {
  const visit = useContext(VisitContext);
  if (!visit) throw new Error("Missing VisitSelection");
  return visit;
}
