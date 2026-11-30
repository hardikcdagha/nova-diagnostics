import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Admin-only staff management that needs the service role:
 *   invite  { email, full_name?, role }  give someone access (staff, doctor or admin) and email
 *                                        them a link to set their password
 *   resend  { staff_id }                 send a fresh invite link
 *   reset   { staff_id }                 email a link to set a new password
 * The link opens /admin/accept-invite/ on the site, where they enter their
 * new password twice. Emails go from the fixed Nova Diagnostics sender via
 * Resend. Only an active staff_users row with role 'admin' may call this.
 */

const ALLOWED_ORIGINS = new Set([
  "https://www.novadiagnosticslab.com",
  "https://novadiagnosticslab.com",
  "http://localhost:3000",
]);
const FROM = "Nova Diagnostics <contact@novadiagnosticslab.com>";
const SITE = "https://www.novadiagnosticslab.com";
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const ROLES = { admin: "Admin", doctor: "Doctor", staff: "Staff" } as const;
type Role = keyof typeof ROLES;

function json(body: unknown, status: number, origin: string | null) {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" });
  if (origin && ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A one-time sign-in link for this email. New people get an invite link; anyone
 * who already has an account (for example a patient login) gets a
 * set-password link instead. Returns the account and the hashed token.
 */
async function signInLink(admin: SupabaseClient, email: string, fullName: string | null, preferInvite: boolean) {
  if (preferInvite) {
    const inv = await admin.auth.admin.generateLink({ type: "invite", email, options: fullName ? { data: { full_name: fullName } } : undefined });
    if (!inv.error && inv.data.user && inv.data.properties?.hashed_token) {
      return { user: inv.data.user, tokenHash: inv.data.properties.hashed_token, type: inv.data.properties.verification_type || "invite" };
    }
    const already = /already|registered|exists/i.test(inv.error?.message ?? "") || (inv.error as { code?: string } | null)?.code === "email_exists";
    if (inv.error && !already) throw new Error(`invite link: ${inv.error.message}`);
  }
  const rec = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (rec.error || !rec.data.user || !rec.data.properties?.hashed_token) throw new Error(`recovery link: ${rec.error?.message ?? "no token"}`);
  return { user: rec.data.user, tokenHash: rec.data.properties.hashed_token, type: rec.data.properties.verification_type || "recovery" };
}

async function sendEmail(to: string, subject: string, text: string, html: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) throw new Error("RESEND_API_KEY not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
  });
  if (!res.ok) throw new Error(`resend status ${res.status}`);
  const out = (await res.json().catch(() => ({}))) as { id?: string };
  if (!out.id) throw new Error("resend returned no id");
  return out.id;
}

function emailBody(opts: { name: string | null; inviter: string; role: Role; link: string; kind: "invite" | "reset" }) {
  const hello = opts.name ? `Hello ${opts.name},` : "Hello,";
  const lead =
    opts.kind === "invite"
      ? `${opts.inviter} has invited you to the Nova Diagnostics staff workspace as ${ROLES[opts.role]}.`
      : `${opts.inviter} has sent you a link to set a new password for the Nova Diagnostics staff workspace.`;
  const action = opts.kind === "invite" ? "Set your password" : "Set a new password";
  const note = "The link works once. If it has expired, ask an admin to send a new one. If you weren't expecting this email, you can ignore it.";
  const text = `${hello}\n\n${lead}\n\n${action}:\n${opts.link}\n\nAfter setting your password, sign in at ${SITE}/admin/login/ with this email address.\n\n${note}\n\nNova Diagnostics`;
  const html = `<!doctype html><html><body style="margin:0;background:#f6f6f4;font-family:Helvetica,Arial,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e4e4e0;border-radius:10px">
<tr><td style="padding:28px 32px 8px;text-align:center;font-size:26px;font-weight:bold;letter-spacing:4px">
<span style="color:#d24647">N</span><span style="color:#e7a23d">O</span><span style="color:#629d5b">V</span><span style="color:#4995a3">A</span>
<div style="font-size:11px;letter-spacing:5px;color:#555;font-weight:normal;margin-top:2px">DIAGNOSTICS</div></td></tr>
<tr><td style="padding:16px 32px 8px;font-size:15px;line-height:1.6">
<p style="margin:0 0 12px">${escapeHtml(hello)}</p>
<p style="margin:0 0 20px">${escapeHtml(lead)}</p>
<p style="margin:0 0 24px;text-align:center"><a href="${escapeHtml(opts.link)}" style="display:inline-block;background:#1a1a1a;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold">${action}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#555">After setting your password, sign in at <a href="${SITE}/admin/login/" style="color:#1a1a1a">${SITE.replace("https://", "")}/admin/login</a> with this email address.</p>
<p style="margin:0 0 8px;font-size:12px;color:#777">${escapeHtml(note)}</p>
</td></tr>
<tr><td style="padding:16px 32px 24px;border-top:1px solid #eee;font-size:11px;color:#888;text-align:center">Nova Diagnostics, Sector-14, Vashi, Navi Mumbai</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "forbidden" }, 403, origin);
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin ?? SITE,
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
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    const { data: { user: caller }, error: authError } = await admin.auth.getUser(token);
    if (authError || !caller) return json({ error: "unauthorized" }, 401, origin);
    const { data: me } = await admin.from("staff_users").select("id, role, active, full_name").eq("user_id", caller.id).maybeSingle();
    if (!me || me.role !== "admin" || me.active === false) return json({ error: "forbidden" }, 403, origin);
    const inviter = (me.full_name as string | null)?.trim() || caller.email || "An admin";

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return json({ error: "invalid_request" }, 400, origin);
    const action = body.action;
    // Links point at the site the admin is using (localhost while testing).
    const site = origin && ALLOWED_ORIGINS.has(origin) && origin.startsWith("http://localhost") ? origin : SITE;
    const acceptUrl = (tokenHash: string, type: string) => `${site}/admin/accept-invite/?token_hash=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(type)}`;

    if (action === "invite") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const fullName = typeof body.full_name === "string" && body.full_name.trim() ? body.full_name.trim().slice(0, 120) : null;
      const role = typeof body.role === "string" && Object.hasOwn(ROLES, body.role) ? (body.role as Role) : null;
      if (!EMAIL_PATTERN.test(email) || email.length > 254 || !role) return json({ error: "invalid_fields" }, 422, origin);

      const link = await signInLink(admin, email, fullName, true);
      const { data: existing } = await admin.from("staff_users").select("id, active").eq("user_id", link.user.id).maybeSingle();
      if (existing && existing.active !== false) return json({ error: "already_staff" }, 409, origin);
      const row = { role, active: true, full_name: fullName, email, invited_by: caller.id, invited_at: new Date().toISOString() };
      const saved = existing
        ? await admin.from("staff_users").update(row).eq("id", existing.id)
        : await admin.from("staff_users").insert({ user_id: link.user.id, ...row });
      if (saved.error) {
        console.error("manage-staff: staff row not saved", saved.error.message);
        return json({ error: "save_failed" }, 500, origin);
      }
      const mail = emailBody({ name: fullName, inviter, role, link: acceptUrl(link.tokenHash, link.type), kind: "invite" });
      await sendEmail(email, "You're invited to the Nova Diagnostics staff workspace", mail.text, mail.html);
      console.info("Staff invited", { by: caller.id, user: link.user.id, role });
      return json({ success: true }, 200, origin);
    }

    if (action === "resend" || action === "reset") {
      const staffId = typeof body.staff_id === "string" ? body.staff_id : "";
      const { data: target } = await admin.from("staff_users").select("id, user_id, role, active, full_name, email").eq("id", staffId).maybeSingle();
      if (!target) return json({ error: "not_found" }, 404, origin);
      if (target.active === false) return json({ error: "access_removed" }, 409, origin);
      const { data: account } = await admin.auth.admin.getUserById(target.user_id as string);
      const email = account?.user?.email ?? (target.email as string | null);
      if (!email) return json({ error: "no_email" }, 422, origin);
      const link = await signInLink(admin, email, (target.full_name as string | null) ?? null, action === "resend");
      const kind = action === "resend" ? "invite" : "reset";
      const mail = emailBody({ name: (target.full_name as string | null) ?? null, inviter, role: target.role as Role, link: acceptUrl(link.tokenHash, link.type), kind });
      await sendEmail(
        email,
        kind === "invite" ? "You're invited to the Nova Diagnostics staff workspace" : "Set a new password for the Nova Diagnostics staff workspace",
        mail.text,
        mail.html,
      );
      if (action === "resend") await admin.from("staff_users").update({ invited_at: new Date().toISOString(), invited_by: caller.id }).eq("id", target.id);
      console.info("Staff link sent", { by: caller.id, user: target.user_id, kind });
      return json({ success: true }, 200, origin);
    }

    return json({ error: "invalid_request" }, 400, origin);
  } catch (error) {
    console.error("manage-staff failed", error instanceof Error ? error.message : "unknown_error");
    return json({ error: "send_failed" }, 500, origin);
  }
});
