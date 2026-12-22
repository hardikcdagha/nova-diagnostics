"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Bell, Laptop, MonitorSmartphone, Pencil, RefreshCw, ShieldCheck, Smartphone } from "lucide-react";
import { Alert, Badge, Button, Card, Input, Skeleton } from "@/components/ds";
import { pendingStaffPresence } from "@/components/admin/useStaffPresence";
import { formatDateTimeIST } from "@/lib/format";
import {
  browserLabel,
  recentlyActive,
  reviewNotices,
  type StaffSession,
  type SecuritySnapshot,
} from "@/lib/staffSecurity";
import { staffSupabase } from "@/lib/supabase/staffClient";
import { cn } from "@/lib/utils";

function BrowserName({ session, refresh }: { session: StaffSession; refresh: () => void }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const Device = ["Android", "iPhone", "iPad"].includes(session.platform) ? Smartphone : Laptop;

  if (editing)
    return (
      <form
        className="space-y-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setFailed(false);
          try {
            const { error } = await staffSupabase.rpc("staff_label_browser", {
              p_id: session.browser_id,
              p_label: label.trim(),
            });
            if (error) throw error;
            setEditing(false);
            refresh();
          } catch {
            setFailed(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Input
          autoFocus
          value={label}
          maxLength={40}
          aria-label="Browser label"
          placeholder="Reception PC"
          onChange={(event) => setLabel(event.target.value)}
        />
        <p className="text-xs text-fg-subtle">Use a workstation name. Leave blank to reset.</p>
        {failed && (
          <p role="alert" className="text-sm text-danger">
            Couldn’t save. Try again.
          </p>
        )}
        <div className="flex gap-1">
          <Button size="sm" type="submit" loading={busy}>
            Save
          </Button>
          <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-fg-muted">
        <Device aria-hidden className="size-5" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span className="font-semibold [overflow-wrap:anywhere]">{browserLabel(session)}</span>
          {session.browser_id !== null && (
            <button
              type="button"
              aria-label={"Rename " + browserLabel(session)}
              title="Label this browser"
              onClick={() => {
                setLabel(session.label ?? "");
                setFailed(false);
                setEditing(true);
              }}
              className="grid size-7 shrink-0 place-items-center rounded-sm text-fg-subtle hover:bg-surface-muted hover:text-accent"
            >
              <Pencil aria-hidden className="size-3.5" />
            </button>
          )}
        </div>
        <p className="text-fg-subtle">
          {session.browser} · {session.platform}
        </p>
      </div>
    </div>
  );
}

function Monitor({ snapshot, refresh }: { snapshot: SecuritySnapshot; refresh: () => void }) {
  const [history, setHistory] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const now = Date.parse(snapshot.as_of);
  const notices = reviewNotices(snapshot);
  const sessions = snapshot.sessions.filter((s) => s.open);
  const active = sessions.filter((s) => recentlyActive(s, now));
  const devices = new Set(sessions.map((s) => s.browser_id).filter((id) => id !== null));
  const rows = history ? snapshot.sessions : sessions;
  const layout =
    "grid items-center gap-x-4 gap-y-3 px-4 sm:px-6 sm:grid-cols-2 xl:grid-cols-[1.15fr_1.2fr_1fr_1fr_6rem]";

  return (
    <>
      <Card padded={false} className="grid grid-cols-3 divide-x divide-line">
        {[
          { title: "Active", count: active.length, hint: "Sessions seen in 5 minutes", icon: Activity },
          { title: "Browsers", count: devices.size, hint: "Identified across open sessions", icon: MonitorSmartphone },
          { title: "Flags", count: notices.length, hint: "For review in the past 7 days", icon: Bell },
        ].map(({ title, count, hint, icon: Icon }) => (
          <div key={title} className="min-w-0 p-3 sm:p-5">
            <div className="flex items-center justify-between gap-1 text-sm font-medium text-fg-muted">
              {title}
              <Icon
                aria-hidden
                className={cn("hidden size-5 sm:block", title === "Flags" && count ? "text-warning" : "text-accent")}
              />
            </div>
            <p className="tabular my-1 text-2xl font-semibold tracking-tight sm:text-3xl">{count}</p>
            <p className="text-xs text-fg-subtle sm:text-sm">{hint}</p>
          </div>
        ))}
      </Card>

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <h2 className="text-lg font-semibold">Staff sessions</h2>
          <div
            className="inline-flex rounded-md border border-line bg-surface-muted p-1"
            role="group"
            aria-label="Show sessions"
          >
            {[false, true].map((all) => (
              <button
                key={String(all)}
                type="button"
                aria-pressed={history === all}
                onClick={() => setHistory(all)}
                className={cn(
                  "min-h-9 rounded-sm px-3 text-sm font-medium",
                  history === all ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg",
                )}
              >
                {all ? "Last 30 days" : "Open (" + sessions.length + ")"}
              </button>
            ))}
          </div>
        </div>
        <div
          aria-hidden
          className={cn(
            layout,
            "hidden border-t border-line bg-surface-muted py-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle xl:grid",
          )}
        >
          <span>Account</span>
          <span>Browser</span>
          <span>Signed in</span>
          <span>Last seen</span>
          <span>Status</span>
        </div>
        <ul>
          {rows.map((s) => {
            const recent = recentlyActive(s, now);
            return (
              <li key={s.id} className={cn(layout, "border-t border-line py-4 text-sm")}>
                <div className="min-w-0">
                  <p className="font-semibold [overflow-wrap:anywhere]">{s.name}</p>
                  <p className="mt-0.5 text-fg-subtle">
                    <span className="capitalize">{s.role}</span>
                    {s.current && " · This session"}
                  </p>
                </div>
                <BrowserName session={s} refresh={refresh} />
                <div className="flex justify-between gap-2 text-fg-muted">
                  <span className="text-fg-subtle xl:hidden">Signed in</span>
                  <time dateTime={s.signed_in}>{formatDateTimeIST(s.signed_in)}</time>
                </div>
                <div className="flex justify-between gap-2 text-fg-muted">
                  <span className="text-fg-subtle xl:hidden">Last seen</span>
                  <time dateTime={s.last_seen}>{formatDateTimeIST(s.last_seen)}</time>
                </div>
                <div>
                  <Badge tone={recent ? "success" : "neutral"} dot>
                    {recent ? "Active" : s.open ? "Idle" : "Ended"}
                  </Badge>
                </div>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && (
          <p className="border-t border-line px-5 py-8 text-center text-sm text-fg-muted">
            No {history ? "recent" : "open"} staff sessions recorded yet.
          </p>
        )}
        <p className="border-t border-line px-4 py-3 text-sm leading-5 text-fg-subtle sm:px-6">
          Only sessions seen in the staff workspace appear here. A shared login can’t identify the person using it. Each
          browser profile has its own label. Clearing site data may give it a new one.
        </p>
      </Card>

      <Card padded={false}>
        <div className="flex items-center gap-3 px-4 py-4 sm:px-6">
          <ShieldCheck aria-hidden className="size-5 text-accent" />
          <h2 className="text-lg font-semibold">Activity to review</h2>
          <Badge tone={notices.length ? "warning" : "neutral"}>Last 7 days</Badge>
        </div>
        {notices.length === 0 && (
          <p className="border-t border-line px-4 py-5 text-sm text-fg-muted sm:px-6">
            No activity matched the review rules.
          </p>
        )}
        <ul>
          {notices.slice(0, expanded ? undefined : 4).map((notice, index) => (
            <li
              key={index}
              className="flex flex-col gap-2 border-t border-line px-4 py-4 text-sm sm:flex-row sm:justify-between sm:px-6"
            >
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-semibold">{notice.title}</p>
                <p className="mt-1 text-fg-muted">
                  {notice.name} · {notice.detail}
                </p>
              </div>
              <time className="shrink-0 text-fg-subtle" dateTime={notice.at}>
                {formatDateTimeIST(notice.at)}
              </time>
            </li>
          ))}
        </ul>
        {notices.length > 4 && (
          <Button className="ml-3 mb-2" size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show fewer" : "Show all " + notices.length + " flags"}
          </Button>
        )}
        <details className="border-t border-line px-4 py-3 text-sm leading-6 text-fg-muted sm:px-6">
          <summary className="cursor-pointer font-medium text-accent">What gets flagged?</summary>
          <ul className="mt-2 list-disc pl-5">
            <li>A new browser after the first one seen for an account in the last 30 days.</li>
            <li>Sign-ins outside 8 am to 10 pm Monday to Saturday or 8 am to 1 pm Sunday, India time.</li>
            <li>Four successful sign-ins on one account in 10 minutes.</li>
            <li>
              Five or more edits to verified results in 10 minutes. Only the busiest window per account each day is
              shown.
            </li>
          </ul>
          <p className="mt-2">Flags are prompts to review. They never restrict staff access or interrupt work.</p>
        </details>
      </Card>
    </>
  );
}

export default function SecurityPage() {
  const [snapshot, setSnapshot] = useState<SecuritySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    setLoading(true);
    try {
      await pendingStaffPresence();
      if (controller.signal.aborted) return;
      const { data, error } = await staffSupabase.rpc("staff_security_overview").abortSignal(controller.signal);
      if (error || !data || !Array.isArray(data.sessions) || !Array.isArray(data.bursts)) throw new Error();
      if (pending.current === controller) {
        setSnapshot(data);
        setError(false);
      }
    } catch {
      if (pending.current === controller) {
        setSnapshot(null);
        setError(true);
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const start = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      pending.current?.abort();
      pending.current = null;
    };
  }, [refresh]);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Security</h1>
          <p className="mt-1 text-sm text-fg-subtle" role="status">
            {snapshot
              ? "Updated " + formatDateTimeIST(snapshot.as_of) + " IST · Refreshes every minute"
              : "Staff sessions and unusual activity"}
          </p>
        </div>
        <Button icon={<RefreshCw />} variant="secondary" loading={loading} size="sm" onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>
      {error && (
        <Alert tone="warning">Couldn’t load security activity. Check your admin access and try refreshing.</Alert>
      )}
      {!error && !snapshot && <Skeleton className="h-52 w-full" />}
      {snapshot && <Monitor snapshot={snapshot} refresh={refresh} />}
    </div>
  );
}
