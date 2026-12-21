import { createClient } from "jsr:@supabase/supabase-js@2.120.1";

const site = "https://www.novadiagnosticslab.com";
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const hex = (bytes: Uint8Array) => Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");

// The email link is usable without a Nova login. Requester actions always
// require an independently validated session. Never accept a client address.
Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin === "https://novadiagnosticslab.com" ? origin : site,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  const reply = (state: string, status = 200, requester?: string) =>
    Response.json({ state, requester }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply("invalid", 405);
  try {
    const body = await req.json().catch(() => null);
    const op = body?.op;
    const url = Deno.env.get("SUPABASE_URL")!;
    let account: string | null = null;
    let member: string | null = null;
    let token = "";
    if (op === "request" || op === "remove") {
      const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!jwt) return reply("unauthorized", 401);
      if (
        typeof body.member !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.member)
      ) return reply("invalid", 400);
      const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth });
      const { data, error } = await client.auth.getUser(jwt);
      if (error || !data.user?.id || !data.user.email_confirmed_at) return reply("unauthorized", 401);
      account = data.user.id;
      member = body.member;
      if (op === "request") token = hex(crypto.getRandomValues(new Uint8Array(32)));
    } else if (op === "review" || op === "approve" || op === "revoke") {
      if (typeof body.token !== "string" || !/^[0-9a-f]{64}$/.test(body.token)) return reply("invalid");
      token = body.token;
    } else return reply("invalid", 400);

    const digest = token
      ? hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))))
      : null;
    const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth });
    const decide = (action: string) =>
      service.rpc("nova_family_decision", { op: action, account, member, digest });
    const { data, error } = await decide(op);
    if (error || !data?.state) return reply("failed", 503);
    if (op !== "request" || data.state !== "send") {
      return reply(data.state, 200, account === null ? data.requester : undefined);
    }

    const key = Deno.env.get("RESEND_API_KEY");
    let sent = false;
    if (key && typeof data.to === "string" && /^[^\s,;<>@"]+@[^\s,;<>@"]+\.[^\s,;<>@"]+$/.test(data.to)) {
      const text = `The Nova account ${data.requester} is asking to see your lab reports.

Approve only if you recognise this person and want them to see all your past and future released reports, including results, trends and downloadable PDFs. Sharing continues until you or the account holder remove access. Copies already downloaded cannot be recalled.

Review within 15 minutes
${site}/patient/share/#${token}

Opening the link does not approve the request. If you approve, keep this email and use the same link to stop sharing at any time. Do not forward the link. If you do not recognise the request, decline it or ignore this email.

Nova Diagnostics`;
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: "Nova Diagnostics <contact@novadiagnosticslab.com>",
          to: [data.to],
          subject: "Review a request to share your Nova reports",
          text,
        }),
        signal: AbortSignal.timeout(10000),
      }).catch(() => null);
      sent = !!res?.ok;
    }
    if (!sent) {
      await decide("failed");
      return reply("failed");
    }
    return reply("pending");
  } catch {
    return reply("failed", 503);
  }
});
