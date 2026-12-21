import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Sends WhatsApp messages from the lab's own number through Evolution API
 * (self-hosted, https://github.com/EvolutionAPI/evolution-api).
 *
 *   { action: "status" }                 is the WhatsApp number connected?
 *   { action: "report", report_id, to? } send the patient their report: the PDF
 *                                        as a document with a short message and
 *                                        the secure link (falls back to the
 *                                        message alone if the PDF can't be sent).
 *                                        `to` is a mobile staff typed on the Send
 *                                        page when the order has none; it is used
 *                                        only then, and never saved.
 *
 * Only active staff may call it. The report, the patient's mobile and the
 * link are read here on the server, so the browser never sees the Evolution
 * API key and can't send arbitrary messages: the text is always the report
 * message, and a typed `to` is accepted only for a report with no mobile.
 *
 * Secrets (Supabase > Edge Functions > Secrets):
 *   EVOLUTION_API_URL      e.g. https://whatsapp.example.com (no trailing slash)
 *   EVOLUTION_API_KEY      the Evolution API global key (AUTHENTICATION_API_KEY)
 *   EVOLUTION_INSTANCE     the instance name connected to the lab's WhatsApp
 */

const ALLOWED_ORIGINS = new Set([
  "https://www.novadiagnosticslab.com",
  "https://novadiagnosticslab.com",
  "http://localhost:3000",
]);
const LAB_PHONE = "+91 8433706778";
const SITE = "https://www.novadiagnosticslab.com";

function json(body: unknown, status: number, origin: string | null) {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

/** Indian mobile as Evolution API expects it: country code and digits, no "+". */
function waNumber(mobile: string | null | undefined) {
  const d = (mobile ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  const last10 = d.slice(-10);
  if (!/^[6-9]/.test(last10)) return null;
  return `91${last10}`;
}

/** "MR. HARDIK DAGHA" -> "Hardik Dagha" for the greeting. */
function displayName(raw: string) {
  return raw
    .replace(/^\s*(mr|mrs|ms|miss|master|mast|dr|smt|shri|baby)\b\.?\s*/i, "")
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

async function evolution(path: string, init: RequestInit = {}) {
  const base = Deno.env.get("EVOLUTION_API_URL")?.replace(/\/+$/, "");
  const key = Deno.env.get("EVOLUTION_API_KEY");
  if (!base || !key) throw Object.assign(new Error("not_configured"), { code: "not_configured" });
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", apikey: key, ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body: body as Record<string, unknown> };
}

/** A short reason from an Evolution API error body, for the logs and the staff message. */
function reason(body: Record<string, unknown>) {
  const r = body?.response as { message?: unknown } | undefined;
  const m = r?.message ?? body?.message ?? body?.error;
  return typeof m === "string" ? m : Array.isArray(m) ? JSON.stringify(m) : "";
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "forbidden" }, 403, origin);
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin ?? "https://www.novadiagnosticslab.com",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
      },
    });
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);

  try {
    const token = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json({ error: "unauthorized" }, 401, origin);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "not_configured" }, 500, origin);
    const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user) return json({ error: "unauthorized" }, 401, origin);
    const { data: staff } = await db.from("staff_users").select("id").eq("user_id", user.id).eq("active", true).maybeSingle();
    if (!staff) return json({ error: "forbidden" }, 403, origin);

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const instance = Deno.env.get("EVOLUTION_INSTANCE");
    if (!instance) return json({ error: "not_configured" }, 503, origin);
    const inst = encodeURIComponent(instance);

    if (body?.action === "status") {
      const r = await evolution(`/instance/connectionState/${inst}`, { method: "GET" });
      const state = (r.body?.instance as { state?: string } | undefined)?.state ?? (r.body?.state as string | undefined) ?? null;
      return json({ connected: r.ok && state === "open", state }, 200, origin);
    }

    if (body?.action === "report") {
      const reportId = typeof body.report_id === "string" ? body.report_id : "";
      const { data: report } = await db
        .from("reports")
        .select("id, report_number, patient_name, patient_mobile, test_name, status, token, file_path")
        .eq("id", reportId)
        .maybeSingle();
      if (!report) return json({ error: "not_found" }, 404, origin);
      if (report.status === "revoked" || !report.token) return json({ error: "revoked" }, 409, origin);
      const typed = typeof body.to === "string" ? body.to : "";
      const number = report.patient_mobile ? waNumber(report.patient_mobile as string) : waNumber(typed);
      if (!number) return json({ error: "no_mobile" }, 422, origin);

      const name = displayName(report.patient_name as string);
      // Match the email download action in both the PDF caption and text fallback.
      const link = `${SITE}/r/?t=${encodeURIComponent(report.token as string)}&dl=1`;
      const text =
        `Hello ${name}, your report from Nova Diagnostics is ready.\n\n` +
        `Report No: ${report.report_number}${report.test_name ? `\nTest: ${report.test_name}` : ""}\n\n` +
        `Download report:\n${link}\n\n` +
        `This link is private to you. Please don't forward it.\n\nNova Diagnostics\n${LAB_PHONE}`;

      // 1. The PDF itself, with the message as its caption.
      let sentPdf = false;
      if (report.file_path) {
        const { data: signed } = await db.storage.from("reports").createSignedUrl(report.file_path as string, 600);
        if (signed?.signedUrl) {
          const r = await evolution(`/message/sendMedia/${inst}`, {
            method: "POST",
            body: JSON.stringify({
              number,
              mediatype: "document",
              mimetype: "application/pdf",
              media: signed.signedUrl,
              fileName: `Nova-Diagnostics-${report.report_number}.pdf`,
              caption: text,
            }),
          });
          sentPdf = r.ok;
          if (!r.ok) console.error("send-whatsapp: PDF not sent", r.status, reason(r.body));
          if (!r.ok && /exists|not.*whatsapp|jid/i.test(reason(r.body))) return json({ error: "not_on_whatsapp" }, 422, origin);
        }
      }

      // 2. Otherwise the message with the link.
      if (!sentPdf) {
        const r = await evolution(`/message/sendText/${inst}`, { method: "POST", body: JSON.stringify({ number, text }) });
        if (!r.ok) {
          const why = reason(r.body);
          console.error("send-whatsapp: text not sent", r.status, why);
          if (/exists|not.*whatsapp|jid/i.test(why)) return json({ error: "not_on_whatsapp" }, 422, origin);
          if (/connect|closed|close|qr/i.test(why) || r.status === 404) return json({ error: "disconnected" }, 503, origin);
          return json({ error: "send_failed" }, 502, origin);
        }
      }

      await db.from("report_access_logs").insert({
        report_id: report.id,
        action: "whatsapp_sent",
        success: true,
        access_method: "whatsapp",
        ip_address: null,
        user_agent: null,
      });
      console.info("WhatsApp report sent", { report: report.report_number, by: user.id, pdf: sentPdf, typedNumber: !report.patient_mobile });
      return json({ success: true, pdf: sentPdf }, 200, origin);
    }

    return json({ error: "invalid_request" }, 400, origin);
  } catch (error) {
    if ((error as { code?: string }).code === "not_configured") return json({ error: "not_configured" }, 503, origin);
    console.error("send-whatsapp failed", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "send_failed" }, 500, origin);
  }
});
