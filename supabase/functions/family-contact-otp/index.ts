import { createClient } from "jsr:@supabase/supabase-js@2.120.1";

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const encoder = new TextEncoder();
function code() {
  const a = new Uint32Array(1);
  do {
    crypto.getRandomValues(a);
  } while (a[0] >= 4294000000);
  return String(a[0] % 1000000).padStart(6, "0");
}
async function sendEmail(email: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return false;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "Nova Diagnostics <contact@novadiagnosticslab.com>",
      to: [email],
      subject: "Your Nova Family verification code",
      text,
    }),
    signal: AbortSignal.timeout(10000),
  });
  return r.ok;
}
async function sendPhone(phone: string, text: string) {
  const url = Deno.env.get("EVOLUTION_API_URL")?.replace(/\/+$/, "");
  const key = Deno.env.get("EVOLUTION_API_KEY");
  const instance = Deno.env.get("EVOLUTION_INSTANCE");
  if (!url || !key || !instance || !/^[6-9]\d{9}$/.test(phone)) return false;
  const r = await fetch(url + "/message/sendText/" + encodeURIComponent(instance), {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ number: "91" + phone, text }),
    signal: AbortSignal.timeout(10000),
  });
  return r.ok;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin === "https://novadiagnosticslab.com"
      ? origin
      : "https://www.novadiagnosticslab.com",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  const reply = (state: string, status = 200) => Response.json({ state }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply("invalid", 405);
  try {
    const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jwt) return reply("unauthorized", 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth });
    const { data: { user }, error } = await client.auth.getUser(jwt);
    if (error || !user?.email_confirmed_at) return reply("unauthorized", 401);
    const body = await req.json().catch(() => null);
    const op = body?.op;
    if (!["prepare", "start", "finish", "next", "only"].includes(op)) return reply("invalid");
    const delivering = op === "start" || op === "next";
    const entry = body.entry;
    if (
      !entry || typeof entry !== "object" || Array.isArray(entry) || JSON.stringify(entry).length > 1800 ||
      Object.values(entry).some((v) => v !== null && typeof v !== "string") ||
      (entry.id != null && !uuid.test(entry.id)) ||
      (entry.date_of_birth != null && !/^\d{4}-\d\d-\d\d$/.test(entry.date_of_birth))
    ) return reply("invalid");
    if (op === "next" && (typeof body.challenge !== "string" || !uuid.test(body.challenge))) {
      return reply("invalid");
    }
    const challenge = delivering || op === "prepare" ? crypto.randomUUID() : body.challenge;
    if (typeof challenge !== "string" || !uuid.test(challenge)) return reply("invalid");

    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const service = createClient(url, secret, { auth });
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = async (channel: string, value: unknown) => {
      if (typeof value !== "string" || !/^\d{6}$/.test(value)) return null;
      const bytes = await crypto.subtle.sign(
        "HMAC",
        key,
        encoder.encode(["family-contact", user.id, challenge, channel, value].join("|")),
      );
      return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
    };
    const emailCode = delivering ? code() : body.emailCode;
    const phoneCode = delivering ? code() : body.phoneCode;
    const args = {
      account: user.id,
      entry: { ...entry, previous: op === "next" ? body.challenge : null },
      challenge_id: challenge,
      email_hash: await digest("email", emailCode),
      phone_hash: await digest("mobile", phoneCode),
    };
    const result = await service.rpc("nova_family_contact", { op, ...args });
    if (result.error || !result.data) return reply("failed", 503);
    const { state, email, mobile } = result.data;
    if (state === "choose") return Response.json({ state, email: !!email, mobile: !!mobile }, { headers });
    if (state !== "send" || !delivering) return reply(state);
    // Only a single, server-selected destination can receive a message.
    if (!!email === !!mobile) return reply("failed", 503);
    const message = (otp: string) =>
      `Nova Diagnostics • Your Family verification code is ${otp}. It expires in 10 minutes. Share it only with the person you want to add you to their Nova Family for bookings. This code does not share reports or sign anyone in. Ignore it if you did not expect this request.`;
    const sent = email
      ? await sendEmail(email, message(emailCode)).catch(() => false)
      : await sendPhone(mobile, message(phoneCode)).catch(() => false);
    if (!sent) {
      await service.rpc("nova_family_contact", { op: "failed", ...args });
      return reply(mobile ? "phone_failed" : "email_failed");
    }
    return Response.json({ state: "pending", challenge, email: !!email, mobile: !!mobile }, { headers });
  } catch {
    return reply("failed", 503);
  }
});
