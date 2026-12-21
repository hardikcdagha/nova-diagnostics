/**
 * Sending from the lab's own WhatsApp number (Evolution API, through the
 * send-whatsapp Edge Function). The browser only names the report; the
 * server looks up the patient's mobile and the link.
 */
import { staffSupabase as db } from "@/lib/supabase/staffClient";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

const MESSAGES: Record<string, string> = {
  not_configured: "Nova's WhatsApp isn't set up yet. Use Open in WhatsApp instead.",
  disconnected: "Nova's WhatsApp is disconnected. Reconnect it on the server, or use Open in WhatsApp.",
  not_on_whatsapp: "This mobile number isn't on WhatsApp.",
  no_mobile: "This report has no valid mobile number.",
  revoked: "This report's link is revoked. Issue a new link first.",
  not_found: "This report wasn't found.",
  unauthorized: "Your session has ended. Sign in again.",
  forbidden: "You don't have access to send this.",
};

async function call(body: Record<string, unknown>) {
  const {
    data: { session },
  } = await db.auth.getSession();
  let res: Response;
  try {
    res = await fetch(`${process.env.NEXT_PUBLIC_CRM_BUILD === "1" ? "" : SUPABASE_URL}/functions/v1/send-whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  if (res.status === 404 && !res.headers.get("content-type")?.includes("json")) throw new Error(MESSAGES.not_configured);
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

/** Is the lab's WhatsApp number connected? null when it isn't set up (or can't be checked). */
export async function whatsappConnected(): Promise<boolean | null> {
  try {
    const { ok, json } = await call({ action: "status" });
    if (!ok) return null;
    return json.connected === true;
  } catch {
    return null;
  }
}

/**
 * Sends the report to the patient: the PDF with a short message and the link.
 * `to` is a mobile typed on the Send page for an order with no mobile; the
 * server uses it only when the report has none, and doesn't save it.
 */
export async function sendReportOnWhatsApp(reportId: string, to?: string): Promise<{ pdf: boolean }> {
  const { ok, json } = await call({ action: "report", report_id: reportId, ...(to ? { to } : {}) });
  if (!ok || json.success !== true) {
    const code = typeof json.error === "string" ? json.error : "";
    throw new Error(MESSAGES[code] ?? "The WhatsApp message couldn't be sent. Try again, or use Open in WhatsApp.");
  }
  return { pdf: json.pdf === true };
}
