import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Restrict CORS to known origins only — no wildcard
// This function is called from the admin portal with an authenticated session.
const ALLOWED_ORIGINS = [
  "https://www.novadiagnosticslab.com",
  "https://novadiagnosticslab.com",
  "http://localhost:3000",
];

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}


/** Escape text before putting it into the HTML email. */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const REPORT_NUMBER_RE = /^[A-Za-z0-9-]{3,40}$/;
// Only Nova share links may be emailed from this function.
const REPORT_URL_RE = /^https:\/\/(www\.)?novadiagnosticslab\.com\/r\/\?t=[A-Za-z0-9_-]{20,}$/;

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const cors = corsHeaders(origin);

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    // ── 1. Auth: must be an active staff member ────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401, cors);

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: { user }, error: authErr } = await supabase.auth.getUser(
      authHeader.replace("Bearer ", ""),
    );
    if (authErr || !user) return json({ error: "unauthorized" }, 401, cors);

    const { data: staffRow } = await supabase
      .from("staff_users")
      .select("id")
      .eq("user_id", user.id)
      .eq("active", true)
      .maybeSingle();
    if (!staffRow) return json({ error: "forbidden" }, 403, cors);

    // ── 2. Validate payload ────────────────────────────────────────────────
    const { patientEmail, patientName, reportNumber, reportUrl, testName, reportDate } = await req.json();
    if (!patientEmail || !patientName || !reportNumber || !reportUrl) {
      return json({ error: "missing_fields" }, 400, cors);
    }
    if (
      typeof patientEmail !== "string" || !EMAIL_RE.test(patientEmail.trim()) ||
      typeof reportNumber !== "string" || !REPORT_NUMBER_RE.test(reportNumber) ||
      typeof reportUrl !== "string" || !REPORT_URL_RE.test(reportUrl) ||
      typeof patientName !== "string" || patientName.length > 200 ||
      (testName != null && (typeof testName !== "string" || testName.length > 400)) ||
      (reportDate != null && (typeof reportDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)))
    ) {
      return json({ error: "invalid_fields" }, 400, cors);
    }
    const safeName = escapeHtml(patientName.trim());
    const safeNumber = escapeHtml(reportNumber);
    const safeUrl = escapeHtml(reportUrl);
    // The button downloads the PDF straight away; the plain link opens the report page.
    const safeDownloadUrl = escapeHtml(`${reportUrl}&dl=1`);
    const safeTest = testName ? escapeHtml(testName.trim()) : "";
    const prettyDate = reportDate
      ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${reportDate}T00:00:00Z`))
      : "";

    // ── 3. Resend API key ──────────────────────────────────────────────────
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      console.error("RESEND_API_KEY secret not set");
      return json({ error: "email_not_configured" }, 500, cors);
    }

    // ── 4. Build email bodies ──────────────────────────────────────────────
    const detailRow = (label: string, value: string, mono = false, last = false) =>
      value
        ? `<tr><td style="padding:12px 0;${last ? "" : "border-bottom:1px solid #e6ecef;"}color:#6b7480;font-size:13px;width:38%;vertical-align:top;">${label}</td><td style="padding:12px 0;${last ? "" : "border-bottom:1px solid #e6ecef;"}color:#0f1720;font-size:14px;font-weight:600;text-align:right;${mono ? "font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:13px;letter-spacing:0.02em;" : ""}">${value}</td></tr>`
        : "";
    const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>Your Nova Diagnostics report</title>
</head>
<body style="margin:0;padding:0;background:#eef2f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Your report ${safeNumber} is ready. Download it securely in one tap.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f4;padding:36px 14px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 6px 24px rgba(6,26,51,0.08);">

        <!-- Brand -->
        <tr><td style="padding:34px 40px 22px;text-align:center;">
          <div style="font-size:34px;line-height:1;font-weight:800;letter-spacing:6px;">
            <span style="color:#d24647;">N</span><span style="color:#e7a23d;">O</span><span style="color:#629d5b;">V</span><span style="color:#4995a3;">A</span>
          </div>
          <div style="margin-top:6px;font-size:11px;letter-spacing:7px;color:#4b5563;">DIAGNOSTICS</div>
          <div style="margin-top:5px;font-size:11px;font-style:italic;color:#8a929c;">Committed to Care!</div>
        </td></tr>
        <tr><td style="padding:0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="height:4px;background:#d24647;font-size:0;line-height:0;">&nbsp;</td>
            <td style="height:4px;background:#e7a23d;font-size:0;line-height:0;">&nbsp;</td>
            <td style="height:4px;background:#629d5b;font-size:0;line-height:0;">&nbsp;</td>
            <td style="height:4px;background:#4995a3;font-size:0;line-height:0;">&nbsp;</td>
          </tr></table>
        </td></tr>

        <!-- Hero -->
        <tr><td style="padding:38px 40px 8px;text-align:center;background:#f6fafb;">
          <div style="display:inline-block;width:56px;height:56px;line-height:56px;border-radius:50%;background:#e2f1f3;color:#1a7889;font-size:26px;font-weight:700;">&#10003;</div>
          <h1 style="margin:18px 0 8px;color:#061a33;font-size:26px;line-height:1.25;font-weight:700;font-family:Georgia,'Times New Roman',serif;">Your report is ready</h1>
          <p style="margin:0 auto;max-width:420px;color:#4b5563;font-size:15px;line-height:1.6;">Hello <strong style="color:#061a33;">${safeName}</strong>, your test report from Nova Diagnostics is ready. Download it securely below.</p>
        </td></tr>

        <!-- Details + button -->
        <tr><td style="padding:26px 40px 8px;background:#f6fafb;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #e1e8ec;border-radius:14px;">
            <tr><td style="padding:6px 22px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${detailRow("Patient", safeName)}
                ${detailRow("Test", safeTest)}
                ${detailRow("Report date", escapeHtml(prettyDate))}
                ${detailRow("Report no.", safeNumber, true, true)}
              </table>
            </td></tr>
          </table>
        </td></tr>
        <tr><td style="padding:22px 40px 10px;text-align:center;background:#f6fafb;">
          <a href="${safeDownloadUrl}" style="display:block;background:#061a33;color:#ffffff;text-decoration:none;padding:16px 24px;border-radius:12px;font-weight:700;font-size:16px;letter-spacing:0.01em;">&#8595;&nbsp; Download report (PDF)</a>
          <p style="margin:14px 0 0;font-size:13px;color:#6b7480;">or <a href="${safeUrl}" style="color:#1a7889;font-weight:600;text-decoration:underline;">view it online</a></p>
        </td></tr>
        <tr><td style="padding:18px 40px 34px;background:#f6fafb;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef7f8;border-radius:10px;">
            <tr><td style="padding:12px 16px;color:#186170;font-size:13px;line-height:1.5;">&#128274;&nbsp; This link is private to you. Please don&rsquo;t forward this email.</td></tr>
          </table>
        </td></tr>

        <!-- Help -->
        <tr><td style="padding:28px 40px 30px;text-align:center;">
          <p style="margin:0 0 14px;color:#0f1720;font-size:15px;font-weight:600;">Questions about your report?</p>
          <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
            <td style="padding:0 5px;"><a href="https://wa.me/918433706778" style="display:inline-block;border:1px solid #d5dde2;border-radius:10px;padding:10px 16px;color:#0f1720;text-decoration:none;font-size:14px;font-weight:600;">WhatsApp us</a></td>
            <td style="padding:0 5px;"><a href="tel:+918433706778" style="display:inline-block;border:1px solid #d5dde2;border-radius:10px;padding:10px 16px;color:#0f1720;text-decoration:none;font-size:14px;font-weight:600;">Call +91 84337 06778</a></td>
          </tr></table>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:22px 40px 28px;background:#061a33;text-align:center;">
          <p style="margin:0;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:0.04em;">Nova Diagnostics</p>
          <p style="margin:6px 0 0;color:#a9b4c2;font-size:12px;line-height:1.6;">Shop No. 27, Daffodils CHS, Plot 1-1 &amp; 1-2, Sector-14, Vashi, Navi Mumbai 400703</p>
          <p style="margin:6px 0 0;font-size:12px;"><a href="https://www.novadiagnosticslab.com" style="color:#7fd3df;text-decoration:none;">novadiagnosticslab.com</a> <span style="color:#56657a;">&middot;</span> <a href="mailto:contact@novadiagnosticslab.com" style="color:#7fd3df;text-decoration:none;">contact@novadiagnosticslab.com</a></p>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;color:#8a929c;font-size:11px;text-align:center;">You received this because you had a test at Nova Diagnostics.</p>
    </td></tr>
  </table>
</body>
</html>`;

    const textBody =
      `Hello ${patientName},\n\nYour Nova Diagnostics report is ready.\n\nReport No: ${reportNumber}${testName ? `\nTest: ${testName}` : ""}${prettyDate ? `\nReport date: ${prettyDate}` : ""}\n\nDownload the PDF:\n${reportUrl}&dl=1\n\nThis link is private to you. Please don't forward this email.\n\nQuestions? WhatsApp or call +91 84337 06778.\n\nNova Diagnostics\nSector-14, Vashi, Navi Mumbai`;

    // ── 5. Send via Resend API (pure HTTP — works in edge runtime) ─────────
    const sendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "Nova Diagnostics <contact@novadiagnosticslab.com>",
        to: [patientEmail.trim()],
        subject: `Your Nova Diagnostics report is ready (${reportNumber})`,
        html: htmlBody,
        text: textBody,
      }),
    });

    if (!sendRes.ok) {
      const errText = await sendRes.text();
      console.error("Resend API error:", sendRes.status, errText);
      return json({ error: "send_failed" }, 500, cors);
    }

    const result = await sendRes.json();
    console.log(`Report email sent for ${reportNumber}, id:`, result.id);
    return json({ success: true, id: result.id }, 200, cors);

  } catch (err) {
    console.error("send-report-email unhandled error:", err);
    return json({ error: "send_failed" }, 500, corsHeaders(null));
  }
});
