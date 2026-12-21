const env = (name) => Deno.env.get(name);
const base = env("SUPABASE_URL");
const key = env("SUPABASE_SERVICE_ROLE_KEY");
const email = env("RESEND_API_KEY");
const evolution = env("EVOLUTION_API_URL")?.replace(/\/+$/, "");
const apiKey = env("EVOLUTION_API_KEY");
const instance = encodeURIComponent(env("EVOLUTION_INSTANCE") || "");
// Only expose aggregate counters to the authenticated scheduler.
async function emailUsage() {
  if (!email) return { status: 503 };
  try {
    const r = await fetch("https://api.resend.com/usage", {
      method: "GET",
      headers: { Authorization: "Bearer " + email },
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!r.ok) return { status: r.status };
    const { emails, rate_limit } = await r.json();
    function windowUsage(w) {
      if (
        !Number.isSafeInteger(w?.used) ||
        w.used < 0 ||
        !(w.limit === null || (Number.isSafeInteger(w.limit) && w.limit >= 0))
      )
        throw Error("Unknown quota");
      return { used: w.used, limit: w.limit };
    }
    return {
      status: 200,
      daily: windowUsage(emails.daily),
      monthly: windowUsage(emails.monthly),
      rate: Number.isFinite(rate_limit) ? rate_limit : rate_limit?.limit,
    };
  } catch {
    return { status: 503 };
  }
}
async function connected() {
  if (!evolution || !apiKey || !instance) return false;
  try {
    const response = await fetch(
      evolution + "/instance/connectionState/" + instance,
      {
        method: "GET",
        headers: { apikey: apiKey },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) return false;
    const data = await response.json();
    return (data.instance?.state ?? data.state) === "open";
  } catch {
    return false;
  }
}
async function rpc(action, args) {
  const r = await fetch(base + "/rest/v1/rpc/crm_dispatch", {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, args }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) {
    const { code, message } = await r.json().catch(() => ({}));
    console.error(
      "campaign RPC",
      action,
      r.status,
      /^[A-Z0-9]{5,10}$/.test(code) ? code : "unknown",
      message === "Unauthorized" ? "denied" : "error",
    );
    throw Error("Queue unavailable");
  }
  return r.json();
}
// Map provider errors to fixed messages. Raw responses can contain patient data.
async function rejection(r, mail) {
  const status = r.status;
  if (status >= 500 || status === 408 || status === 409)
    return {
      state: "unknown",
      reason:
        "Provider did not confirm acceptance (HTTP " +
        status +
        "). Check provider records.",
    };
  const data = await r.json().catch(() => null);
  let reason = "Provider rejected the message";
  if (status === 429) reason = "Provider rate or sending limit reached";
  else if (status === 401 || status === 403)
    reason = "Provider denied access. Ask an administrator to check the sender";
  else if (status === 413) reason = "Message exceeds the provider size limit";
  else if (mail && data?.name === "invalid_to_address")
    reason = "Email address rejected";
  else if (
    !mail &&
    /not (?:on|a valid) whatsapp|"exists":false/i.test(JSON.stringify(data))
  )
    reason = "Number is not registered on WhatsApp";
  else if (!mail && status === 404) reason = "WhatsApp instance unavailable";
  else if (status === 400 || status === 422)
    reason = "Provider rejected the recipient or message format";
  return { state: "failed", reason: reason + " (HTTP " + status + ")" };
}
function campaignHTML(job, link) {
  const body = job.body
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br>");
  const image = job.open_key
    ? '<img width="1" height="1" alt="" src="' +
      base +
      "/functions/v1/crm-receipts?open=" +
      encodeURIComponent(job.open_key) +
      '">'
    : "";
  return (
    '<div style="font:16px/1.5 sans-serif">' +
    body +
    '</div><p><a href="' +
    link +
    '">Unsubscribe from Nova campaign emails</a></p><small>This campaign measures email opens when images load.</small>' +
    image
  );
}
async function send(job) {
  const mail = job.channel === "Email";
  const link =
    "https://crm.novadiagnosticslab.com/api/unsubscribe?stop=" + job.token;
  const payload = mail
    ? {
        from: "Nova Diagnostics <contact@novadiagnosticslab.com>",
        to: [job.destination],
        subject: job.subject,
        html: campaignHTML(job, link),
        text: job.body + "\n\nStop Nova campaign emails\n" + link,
        headers: {
          "List-Unsubscribe": "<" + link + ">",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }
    : {
        number: job.destination,
        text: job.body + "\n\nStop Nova WhatsApp campaigns\n" + link,
      };
  const r = await fetch(
    mail
      ? "https://api.resend.com/emails"
      : evolution + "/message/sendText/" + instance,
    {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(mail
          ? {
              Authorization: "Bearer " + email,
              "Idempotency-Key": job.revision
                ? job.id + "-" + job.revision
                : job.id,
            }
          : { apikey: apiKey }),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!r.ok) return rejection(r, mail);
  const data = await r.json();
  const provider = mail ? data.id : data.key?.id;
  return provider
    ? { state: "accepted", provider }
    : {
        state: "unknown",
        reason: "Provider returned no message ID. Check provider records.",
      };
}
Deno.serve(async (req) => {
  const stop = new URL(req.url).searchParams.get("stop");
  if (stop && /^[a-f0-9-]{36}$/.test(stop)) {
    if (req.method === "POST") {
      await rpc("unsubscribe", { token: stop });
      return new Response("Nova campaigns stopped for this destination.");
    }
  }
  const secret = req.headers.get("x-crm-dispatch");
  if (req.method !== "POST" || !secret)
    return new Response(null, { status: 403 });
  try {
    await rpc("authorize", { secret });
  } catch {
    return new Response(null, { status: 403 });
  }
  const [whatsapp, usage] = await Promise.all([connected(), emailUsage()]);
  await rpc("ready", { secret, email: !!email, whatsapp, usage });
  const start = Date.now();
  for (let i = 0; i < 12 && Date.now() - start < 40000; i++) {
    const job = await rpc("claim", { secret });
    if (!job) break;
    if (job.skip) continue;
    const result = await send(job).catch(() => ({
      state: "unknown",
      reason:
        "Connection interrupted or response unreadable. Check provider records.",
    }));
    await rpc("finish", {
      secret,
      id: job.id,
      revision: job.revision ?? 0,
      ...result,
    });
    if (job.channel === "WhatsApp" && result.state === "unknown") break;
    await new Promise((resolve) =>
      setTimeout(resolve, job.channel === "WhatsApp" ? 2000 : 600),
    );
  }
  return new Response(null, { status: 204 });
});
