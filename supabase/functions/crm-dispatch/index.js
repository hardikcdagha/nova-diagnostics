const env = (name) => Deno.env.get(name);
const base = env("SUPABASE_URL");
const key = env("SUPABASE_SERVICE_ROLE_KEY");
const email = env("RESEND_API_KEY");
const wa = env("WHATSAPP_ACCESS_TOKEN"),
  phone = env("WHATSAPP_PHONE_NUMBER_ID");
const templates =
  wa && phone
    ? JSON.parse(env("CRM_WHATSAPP_TEMPLATES") || "[]").filter(
        (t) =>
          /^[a-z0-9_]+$/.test(t.name) &&
          t.language &&
          t.body &&
          ["Service", "Marketing"].includes(t.purpose) &&
          !t.body.includes("{{"),
      )
    : [];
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
async function send(job) {
  const mail = job.channel === "Email";
  const link =
    "https://crm.novadiagnosticslab.com/api/unsubscribe?stop=" + job.token;
  const payload = mail
    ? {
        from: "Nova Diagnostics <contact@novadiagnosticslab.com>",
        to: [job.destination],
        subject: job.subject,
        text: job.body + "\n\nStop Nova campaign emails\n" + link,
        headers: {
          "List-Unsubscribe": "<" + link + ">",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }
    : {
        messaging_product: "whatsapp",
        to: job.destination,
        type: "template",
        template: {
          name: job.template.name,
          language: { code: job.template.language },
        },
      };
  const r = await fetch(
    mail
      ? "https://api.resend.com/emails"
      : "https://graph.facebook.com/v23.0/" + phone + "/messages",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (mail ? email : wa),
        ...(mail ? { "Idempotency-Key": job.id } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!r.ok) return { state: r.status >= 500 ? "unknown" : "failed" };
  const data = await r.json();
  const provider = mail ? data.id : data.messages?.[0]?.id;
  return { state: provider ? "accepted" : "unknown", provider };
}
Deno.serve(async (req) => {
  const stop = new URL(req.url).searchParams.get("stop");
  if (stop && /^[a-f0-9-]{36}$/.test(stop)) {
    if (req.method === "POST") {
      await rpc("unsubscribe", { token: stop });
      return new Response("Nova campaign emails stopped.");
    }
  }
  const secret = req.headers.get("x-crm-dispatch");
  if (req.method !== "POST" || !secret)
    return new Response(null, { status: 403 });
  try {
    await rpc("ready", { secret, email: !!email, templates });
  } catch {
    return new Response(null, { status: 403 });
  }
  const start = Date.now();
  for (let i = 0; i < 12 && Date.now() - start < 40000; i++) {
    const job = await rpc("claim", { secret });
    if (!job) break;
    if (job.skip) continue;
    const result = await send(job).catch(() => ({ state: "unknown" }));
    await rpc("finish", { secret, id: job.id, ...result });
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return new Response(null, { status: 204 });
});
