import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { q, one, type Tx } from "./db";
import { newToken, sha256 } from "./crypto";
import { emailOn, deliver, type RawFile } from "./email";
import { isTier, TIER_LABEL, type Tier } from "./firm-tiers";

export type Role = "firm_admin" | "lead_consultant" | "associate";
export type Plan = "solo" | "firm";
export const PLAN_LABEL: Record<Plan, string> = { solo: "Solo DPO", firm: "DPCO Firm" };
/** The plan name shown to a firm user: Solo DPO, or the DPCO firm's Starter, Growth or Firm plan. */
export const planName = (u: { plan?: Plan; tier?: Tier }) => (u.plan === "solo" ? PLAN_LABEL.solo : TIER_LABEL[u.tier ?? "starter"]);

export type User = {
  id: string; name: string; email: string; mfa_enabled: boolean;
  kind: "firm" | "contact" | "secretary";
  firm_id: string; firm_name: string; plan?: Plan; tier?: Tier; // tier: a DPCO firm's plan (Starter, Growth, Firm)
  dpco_firm_id?: string | null; dpco_name?: string | null; dpco_status?: string | null; // Solo DPO: the DPCO firm they work under, and its approval
  membership_id?: string; role?: Role;
  client_id?: string; contact_id?: string;
  firm_archived?: boolean; // the firm (or the client's DPCO) has been archived by the Secretary
  no_dpco?: boolean; // a company that signed up on its own and hasn't added its DPCO yet (firm_name then reads "your DPCO")
};

export const ROLE_LABEL: Record<string, string> = { firm_admin: "Firm Admin", lead_consultant: "Lead Consultant", associate: "Associate" };

const COOKIE = "sid";

export async function createSession(userId: string, mfaOk: boolean, hours = 12) {
  const token = newToken();
  await q("insert into sessions (token_hash, user_id, mfa_ok, expires_at) values ($1,$2,$3, now() + make_interval(hours => $4))", [sha256(token), userId, mfaOk, hours]);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: hours * 3600 });
}

export async function destroySession() {
  const c = await cookies();
  const t = c.get(COOKIE)?.value;
  if (t) await q("delete from sessions where token_hash = $1", [sha256(t)]);
  c.delete(COOKIE);
}

export async function getUser(): Promise<User | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  const u = await one(`select u.id, u.name, u.email, u.platform_role, u.mfa_enabled from sessions s join users u on u.id = s.user_id
    where s.token_hash = $1 and s.expires_at > now() and s.mfa_ok and u.status = 'active'`, [sha256(t)]);
  if (!u) return null;
  if (u.platform_role === "secretary") return { ...base(u), kind: "secretary", firm_id: "", firm_name: "" };
  const m = await one("select m.id, m.firm_id, m.role, f.name as firm_name, f.plan, f.tier, f.dpco_firm_id, f.dpco_status, d.name as dpco_name, f.archived_at is not null as archived from memberships m join firms f on f.id = m.firm_id left join firms d on d.id = f.dpco_firm_id where m.user_id = $1 and m.status = 'active'", [u.id]);
  if (m) return { ...base(u), kind: "firm", firm_id: m.firm_id, firm_name: m.firm_name, plan: m.plan, tier: isTier(m.tier) ? m.tier : "starter", dpco_firm_id: m.dpco_firm_id, dpco_status: m.dpco_status, dpco_name: m.dpco_name, membership_id: m.id, role: m.role, firm_archived: m.archived };
  const c = await one("select cc.id, cc.client_id, cc.firm_id, f.name as firm_name, f.plan, f.archived_at is not null as archived from client_contacts cc join firms f on f.id = cc.firm_id join clients cl on cl.id = cc.client_id where cc.user_id = $1 and cc.status = 'active'", [u.id]);
  if (c) return { ...base(u), kind: "contact", firm_id: c.firm_id, firm_name: c.plan === "company" ? "your DPCO" : c.firm_name, client_id: c.client_id, contact_id: c.id, firm_archived: c.archived, no_dpco: c.plan === "company" };
  return null;
}
const base = (u: Record<string, any>) => ({ id: u.id, name: u.name, email: u.email, mfa_enabled: u.mfa_enabled });

/** Session that has passed the password but not yet the second factor (S02). */
export async function pendingMfaUser() {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  return one("select u.id, u.email, u.platform_role, u.mfa_enabled, u.mfa_secret from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now() and not s.mfa_ok", [sha256(t)]);
}

// "Trust this device for 30 days" after a two-step sign-in (firm users only, never the Secretary).
const TRUST = "dtrust", TRUST_DAYS = 30;
export async function trustDevice(userId: string) {
  const token = newToken();
  await q("insert into trusted_devices (token_hash, user_id, expires_at) values ($1,$2, now() + make_interval(days => $3))", [sha256(token), userId, TRUST_DAYS]);
  (await cookies()).set(TRUST, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TRUST_DAYS * 86400 });
}
export async function deviceTrusted(userId: string) {
  const t = (await cookies()).get(TRUST)?.value;
  return !!t && !!(await one("select 1 from trusted_devices where token_hash = $1 and user_id = $2 and expires_at > now()", [sha256(t), userId]));
}
/** Forget every trusted device of a user (deactivation, deletion, password change). */
export const forgetDevices = (userId: string, t?: Tx) => (t ? t.query("delete from trusted_devices where user_id = $1", [userId]) : q("delete from trusted_devices where user_id = $1", [userId]));
export async function markMfaPassed() {
  const t = (await cookies()).get(COOKIE)?.value;
  if (t) await q("update sessions set mfa_ok = true where token_hash = $1", [sha256(t)]);
}

/** NFR3: two-step sign-in is mandatory for Firm Admin and Secretary. A Firm Admin needs no setup: without an
 *  authenticator app they get an emailed code at each sign-in (see signIn), so only the Secretary is sent to set up
 *  an app here. DEV_SKIP_MFA=1 bypasses it outside production only. */
export const mfaRequired = (u: User) =>
  u.kind === "secretary" && !u.mfa_enabled && !(process.env.DEV_SKIP_MFA === "1" && process.env.NODE_ENV !== "production");

export const home = (u: User) => (u.kind === "firm" ? "/app" : u.kind === "contact" ? "/portal" : "/secretary");

/** A server action request: the next-action header (with JS) or a form post (without). Page loads are GETs. */
const isAction = (h: Headers) => !!h.get("next-action") || /multipart\/form-data|x-www-form-urlencoded/.test(h.get("content-type") ?? "");

async function need(kind: User["kind"]) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.kind !== kind) redirect("/forbidden");
  if (mfaRequired(u)) redirect("/setup/mfa");
  if (u.firm_archived) redirect("/firm-archived"); // archived by the Secretary: the team and the firm's clients' contacts are kept out until it's restored
  // A Solo DPO picks the DPCO firm they work under, and waits for its approval, before using the workspace (only while there is one to pick).
  if (u.plan === "solo" && u.dpco_status !== "approved" && (await one("select 1 from firms where plan = 'firm' and archived_at is null and id <> $1 limit 1", [u.firm_id]))) redirect("/choose-dpco");
  // DPCO annual subscription (lib/subscription.ts): unpaid or locked → only /subscription; in the 7-day grace, read-only (no server actions).
  if (kind === "firm") {
    const { subscriptionOf } = await import("./subscription");
    const s = await subscriptionOf(u);
    if (s.state === "unpaid" || s.state === "locked") redirect("/subscription");
    const h = await headers();
    if (s.state === "grace" && isAction(h)) redirect("/subscription?error=" + encodeURIComponent("Your subscription has ended, so the workspace is read-only. Renew to make changes."));
  }
  // Client's own annual subscription: 7 days' read-only grace after the end date, then the portal is paused until the DPCO renews.
  if (kind === "contact") {
    // A company on its own pays its client fee before using the portal (a DPCO's client is only invited once paid).
    if (u.no_dpco && (await one(`select 1 from clients c where c.id = $1 and (c.checkout_amount is not null or c.quote_requested_at is not null)
      and not exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid')`, [u.client_id]))) redirect("/company-checkout");
    const { subState } = await import("./subscription-math");
    const { todayWAT } = await import("./rules");
    const c = await one<{ e: string | null }>("select subscription_ends::text as e from clients where id = $1", [u.client_id]);
    const s = c?.e ? subState(c.e, todayWAT()) : "active";
    if (s === "locked" || (s === "grace" && isAction(await headers()))) redirect("/portal-paused");
  }
  return u;
}
export const requireFirm = () => need("firm");
export const requireContact = () => need("contact");
export const requireSecretary = () => need("secretary");

// The client's own contacts approve their self-service assessments (they reach only their own organisation's records).
export const canApprove = (u: User) => u.kind === "contact" || u.role === "firm_admin" || u.role === "lead_consultant";
/** Where a client's self-service pages live for the signed-in user: the portal for the client, the client's workspace for the firm. */
export async function clientBase(clientId: string) {
  return (await getUser())?.kind === "contact" ? "/portal/c" : `/app/clients/${clientId}`;
}
export const isAdmin = (u: User) => u.role === "firm_admin";

/** Features left out of the Solo DPO plan: team seats and spreadsheet import. Sends the user home with a note. */
export async function requireFirmPlan(feature: string) {
  const u = await requireFirm();
  if (u.plan === "solo") redirect(`/app?error=${encodeURIComponent(`${feature} is part of the DPCO Firm plan. Your practice is on the Solo DPO plan.`)}`);
  return u;
}

export async function requireFirmRole(...roles: Role[]) {
  const u = await requireFirm();
  if (!roles.includes(u.role!)) redirect("/forbidden");
  return u;
}

/** SQL fragment limiting clients to what this firm user may see (FR1.3). Uses $1 = firm_id, $2 = membership_id. */
export const clientScope = (u: User, alias = "c") =>
  u.role === "associate"
    ? `${alias}.firm_id = $1 and exists (select 1 from client_assignments ca where ca.client_id = ${alias}.id and ca.membership_id = $2)`
    : `${alias}.firm_id = $1 and $2::uuid is not null`;
export const scopeArgs = (u: User) => [u.firm_id, u.membership_id];

/** FR1.4: every client page and action goes through here. Unassigned or foreign → 403, including by direct URL. */
/** A firm user's client, in scope. Until a client's checkout is paid every client page sends the firm to checkout (opts.unpaid allows the checkout itself). */
export async function requireClient(clientId: string, opts: { write?: boolean; unpaid?: boolean; portal?: boolean } = {}) {
  // Self-service modules (DPIAs, LIAs, Transfer risk, Third-party risk, Remediation, Training plan) opt in with portal: the
  // client's own contacts may then use them for their own organisation only. Every other module stays firm-only.
  if (opts.portal && (await getUser())?.kind === "contact") {
    const c = await requireContact();
    if (!/^[0-9a-f-]{36}$/i.test(clientId) || clientId !== c.client_id) redirect("/forbidden");
    const client = await one("select c.*, c.subscription_ends::text as sub_ends, false as unpaid from clients c where c.id = $1", [clientId]);
    if (!client) redirect("/forbidden");
    if (opts.write && client.archived_at) throw new Error("This client is archived and read-only.");
    return { user: c, client };
  }
  const u = await requireFirm();
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) redirect("/forbidden");
  const client = await one(`select c.*, c.subscription_ends::text as sub_ends, ((c.checkout_amount is not null or c.quote_requested_at is not null) and not exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid')) as unpaid
    from clients c where c.id = $3 and ${clientScope(u)}`, [...scopeArgs(u), clientId]);
  if (!client) redirect("/forbidden");
  if (client.unpaid && !opts.unpaid) redirect(`/app/clients/${client.id}/checkout`);
  if (opts.write && client.archived_at) throw new Error("This client is archived and read-only.");
  return { user: u, client };
}

export async function audit(u: Pick<User, "id" | "firm_id" | "role" | "kind"> | null, action: string, entityType: string, entityId: string | null, extra: { client_id?: string; details?: object; firm_id?: string | null } = {}, t?: Tx) {
  const run = t ? t.query.bind(t) : (s: string, p: unknown[]) => q(s, p);
  await run("insert into audit_events (firm_id, client_id, actor_user_id, actor_role, action, entity_type, entity_id, details) values ($1,$2,$3,$4,$5,$6,$7,$8)", [
    extra.firm_id !== undefined ? extra.firm_id : u?.firm_id || null, extra.client_id ?? null, u?.id ?? null,
    u ? (u.role ?? u.kind) : "system", action, entityType, entityId, JSON.stringify(extra.details ?? {}),
  ]);
}

/**
 * Email/SMS carry no compliance content — only "log in to view" (TRD §9.1).
 * Email goes out through Resend when configured (lib/email.ts); SMS has no provider yet. Every message is recorded in outbound_messages.
 */
// Returns false only when a real email couldn't be delivered. `secret`: a value in the text (an emailed password) that is
// never written to the server log once email is on (with email off, in development, the log is the only way to read it).
export async function send(channel: "email" | "sms", recipient: string, template: string, devText: string, opts: { body?: string; attachments?: string[]; html?: string; brand?: string; files?: RawFile[]; secret?: string } = {}) {
  // body/attachments: kept only for messages that must carry content (e.g. a data subject's response and its evidence files).
  const m = await one<{ id: string }>("insert into outbound_messages (channel, recipient, template_key, body, attachments) values ($1,$2,$3,$4,$5) returning id",
    [channel, recipient, template, opts.body ?? null, opts.attachments?.length ? JSON.stringify(opts.attachments) : null]);
  let delivered = true;
  if (channel === "email" && emailOn()) {
    // Messages with a body use devText as their subject line; short notices are the text itself.
    const ok = await deliver(recipient, template, opts.body ?? devText, opts.body ? devText : null, opts.attachments ?? [], opts.html, opts.brand, opts.files);
    await q("update outbound_messages set status = $2 where id = $1", [m!.id, ok ? "sent" : "failed"]);
    delivered = ok;
  }
  const logged = opts.secret && emailOn() ? devText.split(opts.secret).join("[hidden]") : devText;
  console.log(`[outbound ${channel} → ${recipient}] ${template}: ${logged}${opts.attachments?.length ? ` (+${opts.attachments.length} attachment${opts.attachments.length === 1 ? "" : "s"})` : ""}`);
  return delivered;
}

/** In-app alerts. Breach recipients: assigned team + every Lead Consultant and Firm Admin (FLAG-8 default). */
export async function notifyTeam(firmId: string, clientId: string, kind: string, message: string, link: string) {
  const rows = await q<{ user_id: string; email: string }>(`select distinct m.user_id, u.email from memberships m join users u on u.id = m.user_id
    where m.firm_id = $1 and m.status = 'active' and (m.role in ('firm_admin','lead_consultant') or exists (select 1 from client_assignments ca where ca.membership_id = m.id and ca.client_id = $2))`, [firmId, clientId]);
  for (const r of rows) {
    await q("insert into notifications (firm_id, recipient_user_id, kind, message, link) values ($1,$2,$3,$4,$5)", [firmId, r.user_id, kind, message, link]);
    if (kind === "breach_reported") await send("email", r.email, "breach_alert", `You have a new urgent item. Log in to view: ${process.env.APP_URL ?? "http://localhost:3000"}${link}`);
  }
}

export async function clientIp() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() ?? null;
}
