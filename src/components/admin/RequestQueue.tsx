"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ExternalLink, FileText, Inbox, Mail, MessageCircle, Phone, RefreshCw, Search, Trash2 } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  DetailList,
  Drawer,
  EmptyState,
  Segmented,
  Select,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  useFeedback,
} from "@/components/ds";
import { useAdminEmailComposer } from "@/components/admin/AdminEmailComposer";
import { useStaff } from "@/components/admin/AdminLayoutShell";
import { formatDateTimeIST } from "@/lib/format";
import {
  QUEUES,
  appendNote,
  displayName,
  isOpen,
  isOverdue,
  isStaffNumber,
  parseNotes,
  statusTone,
  waitingFor,
  whatsappLink,
  type QueueKind,
} from "@/lib/staff";
import { staffSupabase as supabase } from "@/lib/supabase/staffClient";
import { cn } from "@/lib/utils";

export type QueueRow = {
  id: string;
  full_name: string;
  mobile: string;
  email: string | null;
  online_reference?:string|null;
  window_id?:string|null;
  booking_contact_email?:string|null;
  status: string;
  staff_notes: string | null;
  created_at: string;
  prescription_file_path?: string | null;
};

export type QueueHelpers<T extends QueueRow> = {
  /** Save fields on the open record. Returns false (and shows an error) on failure. */
  update: (patch: Partial<T>) => Promise<boolean>;
  /** Update the record in this screen only (after a server action already saved it). */
  patch: (patch: Partial<T>) => void;
  changeStatus: (status: string) => Promise<void>;
};

type View = "open" | "done" | "all";

const IDLE_MS = 30_000;

export function RequestQueue<T extends QueueRow>({
  kind,
  description,
  searchText,
  summary,
  details,
  extra,
  fileBucket,
  attention,
}: {
  kind: QueueKind;
  description: string;
  /** Text the search box matches against. */
  searchText: (row: T) => string;
  /** One-line summary shown under the patient name in the list. */
  summary: (row: T) => ReactNode;
  /** Label/value rows in the detail panel. */
  details: (row: T) => Array<{ label: string; value: ReactNode } | null | false>;
  /** Queue-specific section in the detail panel (e.g. appointment). */
  extra?: (row: T, helpers: QueueHelpers<T>) => ReactNode;
  fileBucket?: string;
  /** Optional per-row warning shown in the list (e.g. "Confirmed, no date"). */
  attention?: (row: T) => string | null;
}) {
  const config = QUEUES[kind];
  const { toast, confirm } = useFeedback();
  const { email, canEdit, refreshCounts } = useStaff();
  const { openComposer } = useAdminEmailComposer();

  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>("open");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const deepLinkHandled = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const lastActivity = useRef(0);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      const { data, error } = await supabase.from(config.table).select("*").order("created_at", { ascending: false });
      if (error) {
        setLoadError(`Couldn't load ${config.title.toLowerCase()}. Check your connection and refresh.`);
      } else {
        setLoadError(null);
        setRows((data ?? []) as T[]);
      }
      setNow(Date.now());
      setLoading(false);
    },
    [config.table, config.title],
  );

  useEffect(() => {
    void Promise.resolve().then(() => load());
    // Open a record from a link like ?id=…
    const id = new URLSearchParams(window.location.search).get("id");
    if (id) void Promise.resolve().then(() => setSelectedId(id));
  }, [load]);

  // Refresh quietly every minute while nobody is using the page.
  useEffect(() => {
    lastActivity.current = Date.now();
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const events = ["mousedown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const interval = setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_MS && !selectedId) void load(true);
    }, 60_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(interval);
    };
  }, [load, selectedId]);

  const selected = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId]);

  // A record opened from a link (e.g. the dashboard) counts as viewed, like a click.
  useEffect(() => {
    if (deepLinkHandled.current || !selected) return;
    deepLinkHandled.current = true;
    if (selected.status !== "New") return;
    const id = selected.id;
    void (async () => {
      const { error } = await supabase.from(config.table).update({ status: "Viewed" }).eq("id", id);
      if (error) return;
      setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status: "Viewed" } : r)));
      refreshCounts();
    })();
  }, [selected, config.table, refreshCounts]);

  const counts = useMemo(() => {
    const open = rows.filter((r) => isOpen(kind, r.status)).length;
    return { open, done: rows.length - open, all: rows.length };
  }, [rows, kind]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const inView = view === "all" || (view === "open" ? isOpen(kind, r.status) : !isOpen(kind, r.status));
      if (!inView) return false;
      if (!q) return true;
      return `${r.full_name} ${r.mobile} ${r.email ?? ""} ${searchText(r)}`.toLowerCase().includes(q);
    });
  }, [rows, view, query, kind, searchText]);

  // Oldest open requests first in the Open view, so nothing waits unseen.
  const sorted = useMemo(
    () => (view === "open" ? [...visible].sort((a, b) => a.created_at.localeCompare(b.created_at)) : visible),
    [visible, view],
  );

  const setUrl = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("id", id);
    else url.searchParams.delete("id");
    window.history.replaceState(null, "", url.toString());
  };

  const patchLocal = (id: string, patch: Partial<T>) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const saveStatus = async (row: T, status: string) => {
    const { error } = await supabase.from(config.table).update({ status }).eq("id", row.id);
    if (error) return false;
    patchLocal(row.id, { status } as Partial<T>);
    refreshCounts();
    return true;
  };

  const openRow = async (row: T) => {
    deepLinkHandled.current = true;
    setSelectedId(row.id);
    setUrl(row.id);
    setNoteDraft("");
    setFileUrl(null);
    if (row.status === "New") await saveStatus(row, "Viewed");
  };

  const closeDrawer = useCallback(() => {
    setSelectedId(null);
    setUrl(null);
  }, []);

  const changeStatus = async (status: string) => {
    if (!selected || status === selected.status) return;
    const previous = selected.status;
    if (config.confirm.includes(status)) {
      const ok = await confirm({
        title: `Mark as ${status.toLowerCase()}?`,
        description: `This closes the ${config.singular} for ${displayName(selected.full_name)}. You can reopen it later by changing the status.`,
        confirmLabel: `Mark as ${status.toLowerCase()}`,
        tone: status === "Spam" ? "danger" : "default",
      });
      if (!ok) return;
    }
    const row = selected;
    setSavingStatus(true);
    const saved = await saveStatus(row, status);
    setSavingStatus(false);
    if (!saved) {
      toast({ tone: "danger", title: "Status not changed", description: "Please check your connection and try again." });
      return;
    }
    toast({
      tone: "success",
      title: `Marked as ${status}`,
      description: displayName(row.full_name),
      action: {
        label: "Undo",
        onClick: () => {
          void saveStatus({ ...row, status }, previous).then((ok) =>
            ok ? undefined : toast({ tone: "danger", title: "Couldn't undo", description: "Set the status again from the panel." }),
          );
        },
      },
    });
  };

  const update = async (patch: Partial<T>) => {
    if (!selected) return false;
    const { error } = await supabase.from(config.table).update(patch as Record<string, unknown>).eq("id", selected.id);
    if (error) {
      toast({ tone: "danger", title: "Not saved", description: "Your changes weren't saved. Please try again." });
      return false;
    }
    patchLocal(selected.id, patch);
    if ("status" in patch) refreshCounts();
    return true;
  };

  const addNote = async () => {
    if (!selected || !noteDraft.trim()) return;
    setSavingNote(true);
    // Read the latest notes first, so a colleague's note added meanwhile is kept.
    const { data: latest } = await supabase.from(config.table).select("staff_notes").eq("id", selected.id).maybeSingle();
    const current = (latest as { staff_notes: string | null } | null)?.staff_notes ?? selected.staff_notes;
    const next = appendNote(current, noteDraft, email);
    const { error } = await supabase.from(config.table).update({ staff_notes: next }).eq("id", selected.id);
    setSavingNote(false);
    if (error) {
      toast({ tone: "danger", title: "Note not saved", description: "Your text is still in the box. Please try again." });
      return;
    }
    patchLocal(selected.id, { staff_notes: next } as Partial<T>);
    setNoteDraft("");
    toast({ tone: "success", title: "Note added" });
  };

  const openFile = async (path: string) => {
    if (!fileBucket) return;
    // Open the tab now, while the click still counts, so browsers don't block it.
    const win = window.open("", "_blank");
    setFileLoading(true);
    const { data, error } = await supabase.storage.from(fileBucket).createSignedUrl(path, 300);
    setFileLoading(false);
    if (error || !data?.signedUrl) {
      win?.close();
      toast({ tone: "danger", title: "Couldn't open the file", description: "Please try again." });
      return;
    }
    setFileUrl(data.signedUrl);
    if (win) {
      win.opener = null;
      win.location.href = data.signedUrl;
    }
  };

  const deleteRow = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: `Delete this ${config.singular}?`,
      description: `${displayName(selected.full_name)}'s ${config.singular} will be permanently deleted. This can't be undone. To just close it, change the status instead.`,
      confirmLabel: "Delete permanently",
      tone: "danger",
    });
    if (!ok) return;
    const { error } = await supabase.from(config.table).delete().eq("id", selected.id);
    if (error) {
      toast({ tone: "danger", title: "Not deleted", description: /admin/i.test(error.message) ? "You don't have access to delete this. Sign in again." : "Please try again." });
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== selected.id));
    closeDrawer();
    refreshCounts();
    toast({ tone: "success", title: "Deleted" });
  };

  const notes = selected ? parseNotes(selected.staff_notes) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">{config.title}</h1>
          <p className="mt-1 text-sm text-fg-subtle">{description}</p>
        </div>
        <Button variant="secondary" size="sm" icon={<RefreshCw />} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {loadError ? <Alert tone="danger">{loadError}</Alert> : null}

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Segmented<View>
          label="Filter requests"
          value={view}
          onChange={setView}
          options={[
            { value: "open", label: "Open", count: counts.open },
            { value: "done", label: "Closed", count: counts.done },
            { value: "all", label: "All", count: counts.all },
          ]}
        />
        <div className="relative md:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={`Search ${config.title.toLowerCase()}`}
            placeholder="Search name, mobile, details"
            className="h-10 w-full rounded-md border border-line-input bg-surface pl-9 pr-3 text-sm text-fg shadow-xs outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-focus"
          />
        </div>
      </div>

      <Card padded={false} className="overflow-hidden">
        {loading ? (
          <div className="flex flex-col gap-4 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : sorted.length === 0 ? (
          <EmptyState
            icon={<Inbox />}
            title={query ? "No matches" : view === "open" ? "Nothing waiting" : "No requests here"}
            description={
              query
                ? "Try a different name or mobile number."
                : view === "open"
                  ? `New ${config.title.toLowerCase()} will appear here as patients send them.`
                  : undefined
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <THead>
                  <tr>
                    <TH>Patient</TH>
                    <TH>Request</TH>
                    <TH>Received</TH>
                    <TH>Status</TH>
                  </tr>
                </THead>
                <TBody>
                  {sorted.map((r) => {
                    const open = isOpen(kind, r.status);
                    const overdue = open && isOverdue(r.created_at, now);
                    const warn = attention?.(r);
                    return (
                      <TR
                        key={r.id}
                        interactive
                        selected={r.id === selectedId}
                        onClick={() => void openRow(r)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void openRow(r);
                          }
                        }}
                        tabIndex={0}
                        aria-label={`Open ${displayName(r.full_name)}`}
                      >
                        <TD className="max-w-[16rem]">
                          <p className={cn("truncate font-medium", r.status === "New" && "font-semibold")}>{displayName(r.full_name)}</p>
                          <p className="tabular text-xs text-fg-subtle">{r.mobile}</p>
                        </TD>
                        <TD className="max-w-md">
                          <div className="truncate text-fg-muted">{summary(r)}</div>
                          {warn ? (
                            <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-warning">
                              <AlertTriangle className="size-3.5" aria-hidden="true" />
                              {warn}
                            </p>
                          ) : null}
                        </TD>
                        <TD className="whitespace-nowrap">
                          <p className="text-fg-muted">{formatDateTimeIST(r.created_at)}</p>
                          {open ? (
                            <p className={cn("text-xs", overdue ? "font-semibold text-warning" : "text-fg-subtle")}>
                              Waiting {waitingFor(r.created_at, now)}
                            </p>
                          ) : null}
                        </TD>
                        <TD>
                          <Badge tone={statusTone(r.status)} dot>
                            {r.status}
                          </Badge>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>

            {/* Phone list */}
            <ul className="divide-y divide-line md:hidden">
              {sorted.map((r) => {
                const open = isOpen(kind, r.status);
                const overdue = open && isOverdue(r.created_at, now);
                const warn = attention?.(r);
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => void openRow(r)} className="flex w-full flex-col gap-1 px-4 py-3.5 text-left hover:bg-surface-muted">
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium text-fg">{displayName(r.full_name)}</span>
                        <Badge tone={statusTone(r.status)} dot>
                          {r.status}
                        </Badge>
                      </span>
                      <span className="truncate text-sm text-fg-muted">{summary(r)}</span>
                      {warn ? <span className="text-xs font-medium text-warning">{warn}</span> : null}
                      <span className={cn("text-xs", overdue ? "font-semibold text-warning" : "text-fg-subtle")}>
                        {r.mobile} · {open ? `waiting ${waitingFor(r.created_at, now)}` : formatDateTimeIST(r.created_at)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <Drawer
        open={Boolean(selected)}
        onClose={closeDrawer}
        title={selected ? displayName(selected.full_name) : ""}
        subtitle={selected ? `Received ${formatDateTimeIST(selected.created_at)}` : undefined}
        badge={
          selected ? (
            <Badge tone={statusTone(selected.status)} dot>
              {selected.status}
            </Badge>
          ) : null
        }
        footer={
          selected && canEdit ? (
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" icon={<Trash2 />} onClick={() => void deleteRow()} className="text-danger hover:bg-danger-soft hover:text-danger">
                Delete permanently
              </Button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="flex flex-col gap-6">
            {canEdit ? (
              <div className="-mb-2 flex justify-end">
                <Button variant="secondary" size="sm" icon={<Trash2 />} onClick={() => void deleteRow()} className="border-danger/40 text-danger hover:bg-danger-soft hover:text-danger">
                  Delete {config.singular}
                </Button>
              </div>
            ) : null}
            <div className="grid grid-cols-3 gap-2 [&>*]:min-w-0 [&>*]:px-2">
              <Button href={`tel:${selected.mobile}`} variant="secondary" size="sm" icon={<Phone />}>
                Call
              </Button>
              {whatsappLink(selected.mobile) ? (
                <Button href={whatsappLink(selected.mobile)!} variant="secondary" size="sm" icon={<MessageCircle />}>
                  WhatsApp
                </Button>
              ) : (
                <Button variant="secondary" size="sm" disabled icon={<MessageCircle />}>
                  WhatsApp
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon={<Mail />}
                onClick={() => openComposer({ to: selected.online_reference?selected.booking_contact_email??null:selected.email, recipientName: displayName(selected.full_name) })}
              >
                Email
              </Button>
            </div>

            {isStaffNumber(selected.mobile, selected.full_name) ? (
              <Alert tone="warning" title="This is a Nova staff number">
                The mobile on this request belongs to the lab or its leadership, not the patient. Ask for the patient&apos;s own number.
              </Alert>
            ) : null}

            <DetailList
              items={[
                { label: "Mobile", value: <span className="tabular">{selected.mobile}</span> },
                selected.email ? { label: selected.online_reference?"Report email":"Email", value: selected.email } : null,
                ...details(selected),
              ]}
            />

            {selected.prescription_file_path && fileBucket ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  icon={<FileText />}
                  loading={fileLoading}
                  onClick={() => void openFile(selected.prescription_file_path!)}
                >
                  Open prescription
                </Button>
                {fileUrl ? (
                  <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-accent hover:underline">
                    <ExternalLink className="size-3.5" aria-hidden="true" /> Link valid for 5 minutes
                  </a>
                ) : null}
              </div>
            ) : null}

            {extra?.(selected, { update, changeStatus, patch: (p) => patchLocal(selected.id, p) })}

            <section>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="queue-status" className="text-sm font-semibold text-fg">
                  Status
                </label>
                {savingStatus ? (
                  <span role="status" className="text-xs text-fg-subtle">
                    Saving…
                  </span>
                ) : null}
              </div>
              <Select
                id="queue-status"
                value={selected.status}
                disabled={savingStatus||!!(selected.window_id&&selected.status==="Cancelled")}
                aria-busy={savingStatus || undefined}
                onChange={(e) => void changeStatus(e.target.value)}
                className="mt-2"
              >
                {config.statuses.filter(s=>!selected.window_id||s===selected.status||["Sample Collected","Completed"].includes(s)).map((s) => (
                  <option key={s} value={s}>
                    {s}
                    {config.done.includes(s) ? " (closes request)" : ""}
                  </option>
                ))}
              </Select>
            </section>

            <section>
              <h3 className="text-sm font-semibold text-fg">Staff notes</h3>
              <div className="mt-2 flex flex-col gap-2">
                <Textarea
                  aria-label="New note"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  rows={2}
                  placeholder="Add a note, e.g. Called, will visit tomorrow"
                />
                <div className="flex justify-end">
                  <Button size="sm" onClick={() => void addNote()} loading={savingNote} disabled={!noteDraft.trim()}>
                    Add note
                  </Button>
                </div>
              </div>
              {notes.length ? (
                <ol className="mt-4 flex flex-col gap-3 border-l border-line pl-4">
                  {notes.map((n, i) => (
                    <li key={i} className="text-sm">
                      <p className="text-xs text-fg-subtle">{n.at ? `${n.at} · ${n.by}` : "Earlier note"}</p>
                      <p className="mt-0.5 whitespace-pre-wrap text-fg">{n.text}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-fg-subtle">No notes yet.</p>
              )}
            </section>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
