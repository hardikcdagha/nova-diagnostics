"use client";

import { useEffect } from "react";
import { staffSupabase } from "@/lib/supabase/staffClient";

// The Security page can be the first page opened after signing in. Only its
// snapshot waits for a pending presence update. Staff work never waits on it.
let pending: Promise<void> | undefined;
export function pendingStaffPresence() {
  return pending;
}

async function record(browser: string | null) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    await staffSupabase.rpc("staff_portal_seen", { p_browser: browser }).abortSignal(controller.signal);
  } catch {
    // Best effort. The next interaction can retry.
  } finally {
    clearTimeout(timeout);
  }
}

function profileKey() {
  try {
    const key = "nova-staff-browser";
    const saved = localStorage.getItem(key);
    if (saved && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(saved)) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  } catch {
    return null; // Session visibility still works without persistent browser storage.
  }
}

// Only note that the workspace was used. Never send URLs, DOM targets, input,
// keyboard data or patient context. Background timers do not count as activity.
export function useStaffPresence(account: string | null) {
  useEffect(() => {
    if (!account) return;
    const browser = profileKey();
    let next = 0;
    const seen = () => {
      if (document.visibilityState !== "visible" || Date.now() < next) return;
      next = Date.now() + 60_000;
      pending = record(browser);
    };
    seen();
    const events = ["pointerdown", "keydown", "scroll", "focus"];
    for (const event of events) window.addEventListener(event, seen, { passive: true });
    document.addEventListener("visibilitychange", seen);
    return () => {
      for (const event of events) window.removeEventListener(event, seen);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [account]);
}
