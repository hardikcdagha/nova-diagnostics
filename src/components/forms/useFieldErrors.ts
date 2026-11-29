"use client";

import { useCallback, useState } from "react";

/**
 * Per-field error state. `check` returns true when valid; otherwise it sets the
 * errors and moves focus to the first invalid field (by element id).
 */
export function useFieldErrors<K extends string>(idFor: (key: K) => string) {
  const [errors, setErrors] = useState<Partial<Record<K, string>>>({});

  const check = useCallback(
    (found: Partial<Record<K, string>>, order: K[]) => {
      setErrors(found);
      const first = order.find((k) => found[k]);
      if (first) {
        document.getElementById(idFor(first))?.focus();
        return false;
      }
      return true;
    },
    [idFor],
  );

  const clear = useCallback((key: K) => {
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }, []);

  return { errors, check, clear, setErrors };
}
