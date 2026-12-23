import config from "../scripts/public-config.cjs";
const root = config.SUPABASE_URL;
const channels = new Set([
  "send-report-email",
  "send-staff-email",
  "send-home-collection-email",
  "fallback-report-lookup",
  "manage-staff",
  "send-whatsapp",
]);
const noCache = {
  "cache-control": "no-store",
  "content-type": "application/json",
  "x-content-type-options": "nosniff",
};
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: noCache });
const prompts = {
  followup:
    "Write a short professional quotation follow-up email requesting a reply.",
  appointment:
    "Write a friendly generic appointment reminder email with date and time placeholders.",
  feedback: "Write a short invitation to provide feedback on service.",
  renewal:
    "Write a polite service agreement renewal reminder with placeholders.",
};
const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = url.pathname.split("/").pop();
    if (
      !url.pathname.startsWith("/functions/v1/") &&
      !url.pathname.startsWith("/api/")
    )
      return env.ASSETS.fetch(request);
    if (url.pathname === "/api/unsubscribe") {
      const token = url.searchParams.get("stop");
      if (!token || !/^[a-f0-9-]{36}$/.test(token)) return reply({}, 400);
      if (request.method === "GET")
        return new Response(
          '<!doctype html><meta name="viewport" content="width=device-width"><title>Nova Diagnostics</title><body style="background:#291a22;color:#fff6eb;padding:10%;font:18px sans-serif"><h1>Nova Diagnostics</h1><form method="post"><button style="font:inherit;padding:1em;border-radius:2em;background:#f6b79f">Unsubscribe from these Nova campaigns</button></form>',
          {
            headers: {
              "content-type": "text/html",
              "referrer-policy": "no-referrer",
              "cache-control": "no-store",
            },
          },
        );
      if (request.method === "POST")
        return fetch(root + "/functions/v1/crm-dispatch?stop=" + token, {
          method: "POST",
        });
      return reply({}, 405);
    }
    const ai = url.pathname === "/api/assistant";
    if (
      !ai &&
      (!channels.has(route) || url.pathname !== "/functions/v1/" + route)
    )
      return reply({ error: "not_found" }, 404);
    if (
      request.method !== "POST" ||
      request.headers.get("origin") !== url.origin ||
      !request.headers.get("content-type")?.startsWith("application/json")
    )
      return reply({ error: "forbidden" }, 403);
    const authorization = request.headers.get("authorization");
    if (!authorization?.startsWith("Bearer "))
      return reply({ error: "unauthorized" }, 401);
    const headers = {
      authorization,
      apikey: config.SUPABASE_ANON_KEY,
      "content-type": "application/json",
    };
    try {
      const verify = await fetch(root + "/rest/v1/rpc/crm_access", {
        method: "POST",
        headers: config.NOVA_CLINIC ? { ...headers, "content-profile": "clinic_" + config.NOVA_CLINIC } : headers,
        body: JSON.stringify({
          org: "nova",
          privileged: route === "manage-staff",
        }),
      });
      if (!verify.ok || (await verify.json()) !== true)
        return reply({ error: "forbidden" }, 403);
      if (ai) {
        const { intent } = await request.json();
        if (!Object.hasOwn(prompts, intent))
          return reply({ error: "invalid_intent" }, 422);
        // Only fixed, non-identifying instructions ever reach the model.
        const result = await env.AI.run("@cf/ibm-granite/granite-4.0-h-micro", {
          messages: [
            {
              role: "system",
              content:
                "Return only the email body in English, under 100 words. Use placeholders. Do not invent names, facts, prices, medical advice or contact details.",
            },
            { role: "user", content: prompts[intent] },
          ],
          max_tokens: 256,
        });
        const draft = result.response || result.choices?.[0]?.message?.content;
        return draft ? reply({ draft }) : reply({ error: "unavailable" }, 503);
      }
      const res = await fetch(root + url.pathname, {
        method: "POST",
        headers,
        body: request.body,
        redirect: "error",
      });
      return new Response(res.body, { status: res.status, headers: noCache });
    } catch {
      return reply({ error: "unavailable" }, 503);
    }
  },
};

export default worker;
