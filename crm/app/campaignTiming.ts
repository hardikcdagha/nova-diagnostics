export type Channel = "Email" | "WhatsApp";
export type Job = {
  id: string;
  subject: string;
  channel: Channel;
  body?: string;
  purpose?: string;
  due: string;
  total: number;
  pending: number;
  accepted: number;
  delivered: number;
  engaged: number;
  bounced: number;
  undelivered: number;
  sending: number;
  skipped: number;
  failed: number;
  uncertain: number;
  stopped: number;
  cancelled: string | null;
};
type Limit = { used: number; limit: number | null };
type Stats = {
  sent: number;
  pending: number;
  daily: number;
  monthly: number | null;
  gap: number;
  attempts: string[];
};
export type Status = {
  items: Job[];
  email: boolean;
  email_hold?: string | null;
  whatsapp: boolean;
  online: boolean;
  checked: string | null;
  as_of: string;
  channels: Record<Channel, Stats>;
  provider?: { daily: Limit; monthly: Limit } | null;
};
const minute = 60000,
  day = 1440 * minute;
const nextTick = (ms: number) => (Math.floor(ms / minute) + 1) * minute;
export const formatTime = (s: string | number) =>
  new Date(s).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " IST";
export function remaining(limit: Limit) {
  return limit.limit === null
    ? Infinity
    : Math.max(0, limit.limit - limit.used);
}
export function forecast(status: Status, channel: Channel) {
  const now = Date.parse(status.as_of);
  const stats = status.channels[channel],
    mail = channel === "Email";
  const history = stats.attempts.map((t) => Date.parse(t));
  const daily = Math.max(
    0,
    stats.daily - history.filter((t) => t > now - day).length,
  );
  const monthly =
    stats.monthly === null ? null : Math.max(0, stats.monthly - history.length);
  const provider = status.provider;
  const reserve =
    mail && provider
      ? Math.max(
          0,
          Math.min(
            remaining(provider.daily) - 75,
            remaining(provider.monthly) - 2250,
          ),
        )
      : Infinity;
  const paused = !status.online
    ? "Scheduler offline"
    : mail
      ? !status.email
        ? "Email unavailable"
        : !provider
          ? "Waiting for a current email quota check"
          : reserve === 0
            ? "Capacity reserved for essential email"
            : null
      : !status.whatsapp
        ? "WhatsApp disconnected"
        : null;
  const finishes = new Map<string, number>();
  // Simulate the dispatcher's FIFO order, minute ticks and sliding windows.
  // A reservation occurs just after the minute, so the next eligible tick
  // follows the minute in which the gap or the rolling window expires.
  let next: number | undefined;
  function slot(due: number) {
    const n = history.length;
    return Math.max(
      nextTick(now),
      Math.ceil(due / minute) * minute,
      n ? nextTick(history[n - 1] + stats.gap * minute) : 0,
      n >= stats.daily ? nextTick(history[n - stats.daily] + day) : 0,
      stats.monthly && n >= stats.monthly
        ? nextTick(history[n - stats.monthly] + 30 * day)
        : 0,
    );
  }
  if (!paused) {
    for (const job of status.items) {
      if (job.channel !== channel || job.cancelled || !job.pending) continue;
      const due = Date.parse(job.due);
      for (let i = 0; i < job.pending; i++) {
        const send = slot(due);
        next ??= send;
        history.push(send);
      }
      finishes.set(job.id, history[history.length - 1]);
    }
  }
  return { daily, monthly, paused, finishes, next, reserve };
}
