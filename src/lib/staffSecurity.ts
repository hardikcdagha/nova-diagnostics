export type StaffSession = {
  id: number;
  account: number;
  name: string;
  role: string;
  browser_id: number | null;
  label: string | null;
  browser: string;
  platform: string;
  signed_in: string;
  first_seen: string;
  last_seen: string;
  new_browser: boolean;
  current: boolean;
  open: boolean;
};

export type SecuritySnapshot = {
  as_of: string;
  sessions: StaffSession[];
  bursts: { name: string; at: string; changes: number }[];
};

export function browserLabel(session: StaffSession) {
  return session.label || (session.browser_id ? "Browser " + session.browser_id : "Unlabelled browser");
}

const minute = 60_000;
const week = 7 * 24 * 60 * minute;

export function recentlyActive(session: StaffSession, now: number) {
  return session.open && Date.parse(session.last_seen) >= now - 5 * minute;
}

function outsideHours(timestamp: number) {
  // Nova opens at 08:00 IST every day. Closing is 13:00 Sunday and 22:00 otherwise.
  const local = new Date(timestamp + 330 * minute);
  return local.getUTCHours() < 8 || local.getUTCHours() >= (local.getUTCDay() === 0 ? 13 : 22);
}

type Notice = { at: string; title: string; detail: string; name: string };

export function reviewNotices(snapshot: SecuritySnapshot): Notice[] {
  const cutoff = Date.parse(snapshot.as_of) - week;
  const notices = snapshot.bursts.map(({ at, name, changes }) => ({
    at,
    name,
    title: "Verified results edited",
    detail: changes + " changes in 10 minutes. Check whether a batch correction was expected.",
  }));
  const recent = new Map<number, number[]>();
  const sorted = [...snapshot.sessions].sort((a, b) => Date.parse(a.signed_in) - Date.parse(b.signed_in));
  for (const session of sorted) {
    const { name, account } = session;
    const detail = [browserLabel(session), session.browser, session.platform].join(" · ");
    if (session.new_browser && Date.parse(session.first_seen) >= cutoff) {
      notices.push({ at: session.first_seen, name, title: "New browser for this account", detail });
    }
    const time = Date.parse(session.signed_in);
    if (time < cutoff - 10 * minute) continue;
    const times = (recent.get(account) ?? []).filter((t) => time - t <= 10 * minute);
    times.push(time);
    recent.set(account, times);
    if (time < cutoff) continue;
    if (outsideHours(time)) notices.push({ at: session.signed_in, name, title: "Sign-in outside lab hours", detail });
    if (times.length === 4)
      notices.push({
        at: session.signed_in,
        name,
        title: "Repeated sign-ins",
        detail: "Four sessions started within 10 minutes on this account.",
      });
  }
  return notices.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
