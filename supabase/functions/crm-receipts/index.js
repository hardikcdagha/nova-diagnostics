const env = (name) => Deno.env.get(name);
const db = env("SUPABASE_URL");
const key = env("SUPABASE_SERVICE_ROLE_KEY");
const mailHeaders = { Authorization: "Bearer " + env("RESEND_API_KEY") };
const evo = env("EVOLUTION_API_URL")?.replace(/\/+$/, "");
const inst = encodeURIComponent(env("EVOLUTION_INSTANCE") || "");
async function request(url, opts) {
  return fetch(url, {
    ...opts,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
}
async function rpc(name, action, args) {
  const r = await request(db + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, args }),
  });
  if (!r.ok) throw Error("Receipt database unavailable");
  return r.json();
}
function lookupWA(id) {
  return request(evo + "/chat/findMessages/" + inst, {
    method: "POST",
    headers: {
      apikey: env("EVOLUTION_API_KEY"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      where: { key: { id, fromMe: true } },
      page: 1,
      offset: 1,
    }),
  });
}
function lookupEmail(id) {
  return request("https://api.resend.com/emails/" + encodeURIComponent(id), {
    method: "GET",
    headers: mailHeaders,
  });
}
// Only inspect the specific outgoing message that the dispatcher accepted.
async function receipt(job) {
  const mail = job.channel === "Email";
  const id = job.provider_id;
  if (!id || typeof id !== "string") return "unavailable";
  const r = await (mail ? lookupEmail(id) : lookupWA(id));
  if (!r.ok) return "unavailable";
  const data = await r.json();
  if (mail) {
    if (data.id !== id) return "unavailable";
    switch (data.last_event) {
      case "delivered":
        return "delivered";
      case "bounced":
        return "bounced";
      case "opened":
        return "opened";
      case "failed":
      case "suppressed":
        return "undelivered";
      case "sent":
      case "queued":
      case "delivery_delayed":
      case "clicked":
      case "complained":
        return "waiting";
      default:
        return "unavailable";
    }
  }
  const message = data.messages?.records?.find(
    (m) => m.key?.id === id && m.key?.fromMe === true,
  );
  if (!message) return "unavailable";
  const states = [
    message.status,
    ...(message.MessageUpdate || []).map((u) => u.status),
  ];
  if (states.some((s) => ["READ", "PLAYED", 4, 5].includes(s))) return "read";
  if (states.some((s) => ["DELIVERY_ACK", 3].includes(s))) return "delivered";
  if (states.includes("ERROR")) return "undelivered";
  return "waiting";
}
Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get("open");
  if (
    req.method === "GET" &&
    token &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(token)
  ) {
    // Never disclose whether the token exists or store client IPs/user agents in the CRM.
    await rpc("crm_receipts", "open", { key: token }).catch(() => null);
    return new Response(
      Uint8Array.from(
        atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
        (ch) => ch.charCodeAt(0),
      ),
      {
        headers: {
          "Content-Type": "image/gif",
          "Cache-Control": "private, no-store, max-age=0",
        },
      },
    );
  }
  const secret = req.headers.get("x-crm-dispatch");
  if (req.method !== "POST" || !secret)
    return new Response(null, { status: 403 });
  let jobs;
  try {
    jobs = await rpc("crm_receipts", "poll", { secret });
  } catch {
    return new Response(null, { status: 403 });
  }
  const start = Date.now();
  for (const job of jobs) {
    if (Date.now() - start > 38000) break;
    const event = await receipt(job).catch(() => "unavailable");
    await rpc("crm_receipts", "record", { ...job, secret, event });
    if (job.channel === "Email")
      await new Promise((resolve) => setTimeout(resolve, 650));
  }
  return new Response(null, { status: 204 });
});
