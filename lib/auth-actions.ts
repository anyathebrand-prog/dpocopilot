"use server";
import { redirect } from "next/navigation";
import { tierForTeam, seatFree, TIER_LABEL } from "./firm-tiers";
import { firmTier } from "./subscription";
import { q, one, tx } from "./db";
import { hashPassword, verifyPassword, sha256, verifyTotp, newOtp, newToken, newPassword } from "./crypto";
import { createSession, destroySession, getUser, pendingMfaUser, markMfaPassed, audit, clientIp, home, send, trustDevice, deviceTrusted } from "./auth";
import { cookies } from "next/headers";
import { after } from "next/server";
import type { Tx } from "./db";
import { INSTALL } from "./install";
import { str, flash } from "./form";
import { readDoc, linkedinOk, NG_STATES } from "./solo-profile";
import { signUpOpen } from "./install";
import { licensedDpcos } from "./ndpc";
import { matchDpco } from "./ndpc-match";

// Login/MFA throttle: 8 failures per key in a 15-minute window (login_attempts table, shared across restarts and instances).
async function throttled(key: string) {
  await q("delete from login_attempts where key = $1 and since < now() - interval '15 minutes'", [key]);
  return ((await one<{ n: number }>("select n from login_attempts where key = $1", [key]))?.n ?? 0) >= 8;
}
const fail = (key: string) => q("insert into login_attempts (key, n) values ($1, 1) on conflict (key) do update set n = login_attempts.n + 1", [key]);
const clearAttempts = (key: string) => q("delete from login_attempts where key = $1", [key]);

const validPassword = (p: string) => p.length >= 10;


/** After sign-in: straight to the user's own home (the public homepage no longer redirects signed-in users). */
async function toHome(): Promise<never> {
  const u = await getUser();
  redirect(u ? home(u) : "/sign-in");
}

export async function signIn(fd: FormData) {
  const email = str(fd, "email").toLowerCase(), password = String(fd.get("password") ?? "");
  const key = `${email}|${await clientIp()}`;
  if (await throttled(key)) redirect(flash("/sign-in", "Too many attempts. Try again in 15 minutes.", "error"));
  const u = await one("select * from users where lower(email) = $1", [email]);
  if (!u || !verifyPassword(password, u.password_hash)) {
    await fail(key);
    await audit(null, "login_failed", "user", u?.id ?? null, { firm_id: null, details: {} });
    redirect(flash("/sign-in", "Email or password is incorrect.", "error"));
  }
  const m = await one("select firm_id, role, status from memberships where user_id = $1", [u.id]);
  const c = await one("select firm_id, client_id, status from client_contacts where user_id = $1", [u.id]);
  if (u.status !== "active" || m?.status === "deactivated" || (!m && !c && u.platform_role !== "secretary") || (c && c.status !== "active"))
    redirect(flash("/sign-in", "Your access has been removed. Contact your firm administrator.", "error"));
  await clearAttempts(key);
  // Second step: an authenticator app for anyone who set one up; otherwise an emailed code for Firm Admins (NFR3).
  // A device the user chose to trust skips it for 30 days (firm users only). DEV_SKIP_MFA=1 (never in production) skips it.
  const second = u.platform_role !== "secretary" && await deviceTrusted(u.id) ? false : u.mfa_enabled || m?.role === "firm_admin";
  const askCode = second && !(process.env.DEV_SKIP_MFA === "1" && process.env.NODE_ENV !== "production");
  await createSession(u.id, !askCode, u.platform_role === "secretary" ? 2 : 12);
  await audit({ id: u.id, firm_id: m?.firm_id ?? c?.firm_id ?? "", role: m?.role, kind: m ? "firm" : c ? "contact" : "secretary" }, "login", "user", u.id, { firm_id: m?.firm_id ?? c?.firm_id ?? null });
  if (askCode) {
    if (!u.mfa_enabled) await emailLoginCode(u.id, u.email);
    redirect("/sign-in/verify");
  }
  await toHome();
}

/** Email a fresh 6-digit sign-in code (10 minutes). Earlier unused codes stop working. */
async function emailLoginCode(userId: string, email: string) {
  const code = newOtp();
  await q("update login_codes set consumed_at = now() where user_id = $1 and consumed_at is null", [userId]);
  await q("insert into login_codes (user_id, code_hash, expires_at) values ($1,$2, now() + interval '10 minutes')", [userId, sha256(`${userId}:${code}`)]);
  await send("email", email, "login_code", `Your ${INSTALL.name} sign-in code is ${code}. It expires in 10 minutes. If you didn't try to sign in, change your password.`);
}

export async function resendLoginCode() {
  const p = await pendingMfaUser();
  if (!p || p.mfa_enabled) redirect("/sign-in");
  const recent = (await one<{ n: number }>("select count(*)::int as n from login_codes where user_id = $1 and created_at > now() - interval '15 minutes'", [p.id]))!.n;
  if (recent >= 5) redirect(flash("/sign-in/verify", "Too many codes sent. Wait 15 minutes, then sign in again.", "error"));
  await emailLoginCode(p.id, p.email);
  redirect(flash("/sign-in/verify", `We sent a new code to ${p.email}.`));
}

export async function verifyMfa(fd: FormData) {
  const p = await pendingMfaUser();
  if (!p) redirect("/sign-in");
  if (await throttled(`mfa|${p.id}`)) { await destroySession(); redirect(flash("/sign-in", "Too many wrong codes. Sign in again later.", "error")); }
  const code = str(fd, "code").replace(/\s/g, "");
  if (p.mfa_enabled) {
    if (!verifyTotp(p.mfa_secret, code)) { await fail(`mfa|${p.id}`); redirect(flash("/sign-in/verify", "That code didn't work. Check your authenticator app and try again.", "error")); }
  } else {
    const c = await one("select id, code_hash, attempts from login_codes where user_id = $1 and consumed_at is null and expires_at > now() order by created_at desc limit 1", [p.id]);
    if (!c) redirect(flash("/sign-in/verify", "That code has expired. Send a new code below.", "error"));
    if (c.attempts >= 5 || c.code_hash !== sha256(`${p.id}:${code}`)) {
      await q("update login_codes set attempts = attempts + 1 where id = $1", [c.id]);
      await fail(`mfa|${p.id}`);
      redirect(flash("/sign-in/verify", c.attempts >= 5 ? "Too many wrong tries for this code. Send a new code below." : "That code didn't match. Check the latest email from us and try again.", "error"));
    }
    await q("update login_codes set consumed_at = now() where id = $1", [c.id]);
  }
  await clearAttempts(`mfa|${p.id}`);
  if (fd.get("trust") === "on" && p.platform_role !== "secretary") await trustDevice(p.id);
  await markMfaPassed();
  await toHome();
}

export async function setupMfa(fd: FormData) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  const secret = str(fd, "secret");
  if (!/^[A-Z2-7]{32}$/.test(secret) || !verifyTotp(secret, str(fd, "code")))
    redirect(flash(`/setup/mfa?s=${secret}`, "That code didn't match. Enter the current 6-digit code from your app.", "error"));
  await q("update users set mfa_secret = $2, mfa_enabled = true where id = $1", [u.id, secret]);
  await audit(u, "update", "user", u.id, { details: { mfa_enabled: true } });
  redirect(flash(u.kind === "firm" ? "/app" : u.kind === "contact" ? "/portal" : "/secretary", "Two-step sign-in is on"));
}

export async function signUp(fd: FormData) {
  if (str(fd, "plan") === "company") return companySignUp(fd);
  const token = str(fd, "token"), solo = str(fd, "plan") === "solo";
  const back = token ? `/sign-up?token=${encodeURIComponent(token)}` : solo ? "/sign-up?plan=solo" : "/sign-up";
  const team = Number(str(fd, "team_size"));
  if (!(await signUpOpen(token))) redirect(flash("/sign-in", "This workspace is already set up. Sign in, or ask your firm administrator for an invitation.", "error"));
  const name = str(fd, "name"), email = str(fd, "email").toLowerCase(), password = String(fd.get("password") ?? ""), firm = solo ? str(fd, "name") : str(fd, "firm"); // a Solo DPO's practice carries their own name
  if (!name || !firm || !/^\S+@\S+\.\S+$/.test(email)) redirect(flash(back, solo ? "Enter your name and a valid email." : "Enter your name, a valid email and your firm's name.", "error"));
  if (!validPassword(password)) redirect(flash(back, "Use a password of at least 10 characters.", "error"));
  if (!solo && (!Number.isInteger(team) || team < 1 || team > 10_000)) redirect(flash(back, "Enter how many people will use DPO Copilot in your firm, including you.", "error"));
  if (await one("select 1 from users where lower(email) = $1", [email])) redirect(flash(back, "An account with this email exists. Sign in instead.", "error"));
  // Solo DPO: professional details, shown to the DPCO they ask to work under.
  let soloDetails: SoloDetails | null = null;
  if (solo) {
    const years = Number(str(fd, "years_experience")), linkedin = str(fd, "linkedin");
    const cert = await readDoc(fd.get("cert_file")), cv = await readDoc(fd.get("cv_file"));
    if (!str(fd, "phone") || !NG_STATES.includes(str(fd, "state")) || !Number.isInteger(years) || years < 0 || years > 60 || !str(fd, "certification"))
      redirect(flash(back, "Enter your phone number, state, years of experience and certification.", "error"));
    if (!cert || cert === "bad") redirect(flash(back, "Upload your certificate as a PDF, PNG or JPEG under 5 MB.", "error"));
    if (cv === "bad") redirect(flash(back, "Upload your CV as a PDF, PNG or JPEG under 5 MB.", "error"));
    if (!linkedinOk(linkedin)) redirect(flash(back, "Enter your LinkedIn profile as a full link (https://www.linkedin.com/in/…).", "error"));
    if (!cv && !linkedin) redirect(flash(back, "Upload your CV or give your LinkedIn profile.", "error"));
    soloDetails = { phone: str(fd, "phone").slice(0, 40), state: str(fd, "state"), years_experience: years, certification: str(fd, "certification").slice(0, 300), linkedin: linkedin || null, cert, cv: cv || null };
  }
  const ndpc = solo ? null : await dpcoCheck(firm, back);
  await startSignUp({ email, name, firm, team: solo ? null : team, passwordHash: hashPassword(password), solo: soloDetails, ndpc }, back); // confirms the email first; never returns
}

type CompanyDetails = { sector: string | null; departments: number; data_subjects: number | null; website: string | null };

/** A company signing up for its own client portal, without a DPCO yet (it adds one later from the portal). */
async function companySignUp(fd: FormData) {
  const back = "/sign-up?plan=company";
  if (INSTALL.singleFirm) redirect(flash("/sign-in", "Ask your DPCO for an invitation to the client portal.", "error"));
  const name = str(fd, "name"), email = str(fd, "email").toLowerCase(), password = String(fd.get("password") ?? ""), company = str(fd, "company").slice(0, 200);
  if (!name || !company || !/^\S+@\S+\.\S+$/.test(email)) redirect(flash(back, "Enter your name, a valid email and your company's name.", "error"));
  if (!validPassword(password)) redirect(flash(back, "Use a password of at least 10 characters.", "error"));
  const depts = Number(str(fd, "departments_count")), subjects = str(fd, "data_subjects_count") ? Number(str(fd, "data_subjects_count").replace(/,/g, "")) : null;
  if (!str(fd, "departments_count") || ![subjects ?? 0, depts].every((n) => Number.isInteger(n) && n >= 0 && n <= 1e9))
    redirect(flash(back, "Enter the number of departments or units (and data subjects, if you know it) as whole numbers.", "error"));
  const site = str(fd, "website"), { websiteUrl } = await import("./site-text"), website = site ? websiteUrl(site) : null;
  if (site && !website) redirect(flash(back, "Enter the website like example.com or https://example.com.", "error"));
  if (await one("select 1 from users where lower(email) = $1", [email])) redirect(flash(back, "An account with this email exists. Sign in instead.", "error"));
  await startSignUp({ email, name, firm: company, team: null, passwordHash: hashPassword(password), solo: null, ndpc: null,
    company: { sector: str(fd, "sector").slice(0, 120) || null, departments: depts, data_subjects: subjects, website } }, back);
}

/** Creates the company's own firm (no team), its client record and the person signing up as its first client contact. */
async function newCompany(t: Tx, p: { name: string; email: string; password_hash: string; firm: string; company: CompanyDetails }, price: { size: string; fee: number; quote: boolean }) {
  const { insertClient } = await import("./clients");
  const u = await t.query<{ id: string }>("insert into users (name, email, password_hash) values ($1,$2,$3) returning id", [p.name, p.email, p.password_hash]);
  const userId = u.rows[0].id;
  const f = await t.query<{ id: string }>("insert into firms (name, created_by, plan) values ($1,$2,'company') returning id", [p.firm, userId]);
  const firmId = f.rows[0].id, { size, fee, quote } = price;
  const clientId = await insertClient(t, firmId, userId, { name: p.firm, sector: p.company.sector, size });
  await t.query("update clients set data_subjects_count = $2, departments_count = $3, checkout_amount = $4, website = $5, quote_requested_at = $6 where id = $1",
    [clientId, p.company.data_subjects, p.company.departments, fee || null, p.company.website, quote ? new Date() : null]);
  await t.query("insert into client_contacts (firm_id, client_id, user_id, name, email, status) values ($1,$2,$3,$4,$5,'active')", [firmId, clientId, userId, p.name, p.email]);
  await audit({ id: userId, firm_id: firmId, kind: "contact" }, "create", "client", clientId, { client_id: clientId, details: { company_sign_up: true } }, t);
  return { userId, clientId, quote, website: p.company.website };
}

type NdpcCheck = { status: "active" | "expired" | "unverified"; name: string | null };

/**
 * Only DPCOs on NDPC's list of licensed DPCOs can create a firm workspace. A name that isn't listed stops sign-up,
 * suggesting listed names that look like it. An Expired licence may sign up (flagged to the Secretary), and if NDPC
 * can't be reached sign-up goes ahead as "unverified". NDPC_DPCO_CHECK=off turns the check off (local testing).
 */
async function dpcoCheck(firm: string, back: string): Promise<NdpcCheck> {
  if (process.env.NDPC_DPCO_CHECK === "off") return { status: "unverified", name: null };
  let r: ReturnType<typeof matchDpco>;
  try { r = matchDpco(await licensedDpcos(), firm); }
  catch (e) { console.error("[ndpc] DPCO sign-up check skipped:", e); return { status: "unverified", name: null }; }
  if (!r.match) redirect(flash(back, `"${firm.slice(0, 120)}" isn't on NDPC's list of licensed DPCOs (services.ndpc.gov.ng). ` + (r.close.length
    ? `Did you mean: ${r.close.join("; ")}? Enter your firm's name as NDPC lists it.`
    : "Enter your firm's name exactly as it appears on your NDPC DPCO licence. Only NDPC-licensed DPCOs can create a firm workspace; a Solo DPO can join under a DPCO instead."), "error"));
  return { status: /^active$/i.test(r.match.status) ? "active" : "expired", name: r.match.name };
}

type Doc = { bytes: Buffer; mime: string; name: string };
type SoloDetails = { phone: string; state: string; years_experience: number; certification: string; linkedin: string | null; cert: Doc; cv: Doc | null };

/** A new firm with its creator as first Firm Admin (the firm's audit trail starts here). */
async function newFirm(t: Tx, a: { name: string; email: string; passwordHash: string; firm: string; plan: "solo" | "firm"; tier: string | null }) {
  const u = await t.query<{ id: string }>("insert into users (name, email, password_hash) values ($1,$2,$3) returning id", [a.name, a.email, a.passwordHash]);
  const f = await t.query<{ id: string }>("insert into firms (name, created_by, plan, tier) values ($1,$2,$3,$4) returning id", [a.firm, u.rows[0].id, a.plan, a.tier]);
  await t.query("insert into memberships (firm_id, user_id, role) values ($1,$2,'firm_admin')", [f.rows[0].id, u.rows[0].id]);
  await audit({ id: u.rows[0].id, firm_id: f.rows[0].id, role: "firm_admin", kind: "firm" }, "create", "firm", f.rows[0].id, {}, t);
  return { u, f };
}

// ---------- DPCO sign-up: confirm the email with a 6-digit code before the firm is created ----------
const PENDING = "psu";
const pendingCookie = async () => (await cookies()).get(PENDING)?.value ?? "";

async function emailSignUpCode(id: string, email: string) {
  const code = newOtp();
  await q("update pending_signups set code_hash = $2, code_expires_at = now() + interval '10 minutes', attempts = 0 where id = $1", [id, sha256(`${id}:${code}`)]);
  await send("email", email, "signup_code", `Your ${INSTALL.name} code to finish creating your account is ${code}. It expires in 10 minutes. If you didn't sign up, ignore this email.`);
}

async function startSignUp(a: { email: string; name: string; firm: string; team: number | null; passwordHash: string; solo: SoloDetails | null; ndpc: NdpcCheck | null; company?: CompanyDetails }, back: string) {
  const recent = (await one<{ n: number }>("select coalesce(sum(sends), 0)::int as n from pending_signups where lower(email) = $1 and created_at > now() - interval '1 hour'", [a.email]))!.n;
  if (recent >= 6) redirect(flash(back, "Too many sign-up attempts for this email. Try again in an hour.", "error"));
  await q("delete from pending_signups where lower(email) = $1 or expires_at < now()", [a.email]);
  const token = newToken();
  const d = a.solo, row = await one<{ id: string }>(`insert into pending_signups (token_hash, email, name, firm, team_size, password_hash, code_hash, code_expires_at, expires_at,
      plan, solo, cert_file, cert_mime, cert_name, cv_file, cv_mime, cv_name, ndpc_status, ndpc_name, company)
    values ($1,$2,$3,$4,$5,$6,'', now(), now() + interval '1 day', $7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id`,
    [sha256(token), a.email, a.name, a.firm, a.team, a.passwordHash, a.company ? "company" : d ? "solo" : "firm",
      d ? JSON.stringify({ phone: d.phone, state: d.state, years_experience: d.years_experience, certification: d.certification, linkedin: d.linkedin }) : null,
      d?.cert.bytes ?? null, d?.cert.mime ?? null, d?.cert.name ?? null, d?.cv?.bytes ?? null, d?.cv?.mime ?? null, d?.cv?.name ?? null, a.ndpc?.status ?? null, a.ndpc?.name ?? null, a.company ? JSON.stringify(a.company) : null]);
  await emailSignUpCode(row!.id, a.email);
  (await cookies()).set(PENDING, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 86400 });
  redirect("/sign-up/verify");
}

/** The sign-up this browser started and hasn't finished, if it's still valid. */
export async function pendingSignUp() {
  const t = await pendingCookie();
  return t ? one<{ id: string; email: string; firm: string; plan: "firm" | "solo" | "company" }>("select id, email, firm, plan from pending_signups where token_hash = $1 and expires_at > now()", [sha256(t)]) : null;
}

export async function resendSignUpCode() {
  const p = await pendingSignUp();
  if (!p) redirect(flash("/sign-up", "That sign-up has expired. Please fill in the form again.", "error"));
  const sends = (await one<{ sends: number }>("update pending_signups set sends = sends + 1 where id = $1 returning sends", [p.id]))!.sends;
  if (sends > 6) redirect(flash("/sign-up/verify", "Too many codes sent. Wait an hour, or sign up again later.", "error"));
  await emailSignUpCode(p.id, p.email);
  redirect(flash("/sign-up/verify", `We sent a new code to ${p.email}.`));
}

export async function verifySignUp(fd: FormData) {
  const t = await pendingCookie();
  const p = t ? await one("select *, code_expires_at < now() as code_expired from pending_signups where token_hash = $1 and expires_at > now()", [sha256(t)]) : null;
  if (!p) redirect(flash("/sign-up", "That sign-up has expired. Please fill in the form again.", "error"));
  const self = "/sign-up/verify", code = str(fd, "code").replace(/[^0-9]/g, "");
  if (p.code_expired) redirect(flash(self, "That code has expired. Send a new code below.", "error"));
  if (p.attempts >= 5 || p.code_hash !== sha256(`${p.id}:${code}`)) {
    await q("update pending_signups set attempts = attempts + 1 where id = $1", [p.id]);
    redirect(flash(self, p.attempts >= 5 ? "Too many wrong tries for this code. Send a new code below." : "That code didn't match. Check the latest email from us and try again.", "error"));
  }
  // Single-firm install: the setup token was checked when the form was sent; a firm created since then closes sign-up.
  if (INSTALL.singleFirm && (await one("select 1 from firms limit 1"))) redirect(flash("/sign-in", "This workspace is already set up. Sign in, or ask your firm administrator for an invitation.", "error"));
  if (await one("select 1 from users where lower(email) = $1", [p.email])) {
    await q("delete from pending_signups where id = $1", [p.id]);
    redirect(flash("/sign-in", "An account with this email exists. Sign in instead.", "error"));
  }
  if (p.plan === "company") {
    const { sizeFor } = await import("./client-size");
    const { feeFor, quoteNeeded } = await import("./checkout");
    const size = sizeFor(p.company.departments), price = { size, fee: await feeFor(size), quote: quoteNeeded(size) }; // read before the transaction
    const r = await tx(async (x) => {
      const r = await newCompany(x, p as any, price);
      await x.query("delete from pending_signups where id = $1", [p.id]);
      return r;
    });
    (await cookies()).delete(PENDING);
    if (r.website) { const { checkClientWebsite } = await import("./site-check"); after(() => checkClientWebsite(r.clientId).catch((e) => console.error("[website-check]", e))); }
    if (r.quote) { const { requestQuote } = await import("./checkout"); await requestQuote(r.clientId); }
    await createSession(r.userId, true);
    if (fd.get("trust") === "on") await trustDevice(r.userId);
    redirect("/portal"); // unpaid: on to /company-checkout first
  }
  const userId = await tx(async (x) => {
    const solo = p.plan === "solo";
    const { u, f } = await newFirm(x, { name: p.name, email: p.email, passwordHash: p.password_hash, firm: p.firm, plan: solo ? "solo" : "firm", tier: solo ? null : tierForTeam(p.team_size) });
    if (solo) {
      const d = p.solo as Omit<SoloDetails, "cert" | "cv">;
      // A Solo DPO signs their documents: start their signatory and contact details from sign-up (editable on My details).
      await x.query("update firms set signatory_name = $2, signatory_title = 'Data Protection Officer', signatory_credentials = $3, email = $4, phone = $5 where id = $1",
        [f.rows[0].id, p.name, d.certification, p.email, d.phone]);
      await x.query(`insert into solo_profiles (firm_id, phone, state, years_experience, certification, ndpc_number, linkedin, cert_file, cert_mime, cert_name, cv_file, cv_mime, cv_name)
        values ($1,$2,$3,$4,$5,null,$6,$7,$8,$9,$10,$11,$12)`, [f.rows[0].id, d.phone, d.state, d.years_experience, d.certification, d.linkedin, p.cert_file, p.cert_mime, p.cert_name, p.cv_file, p.cv_mime, p.cv_name]);
    }
    if (p.ndpc_status) await x.query("update firms set ndpc_dpco_status = $2, ndpc_dpco_name = $3, ndpc_checked_at = now() where id = $1", [f.rows[0].id, p.ndpc_status, p.ndpc_name]);
    // Companies that invited this email to be their DPCO: the requests now wait for this firm (shown on its dashboard).
    if (!solo) await x.query("update dpco_requests set dpco_firm_id = $1 where status = 'pending' and dpco_firm_id is null and lower(invite_email) = $2", [f.rows[0].id, p.email]);
    await x.query("delete from pending_signups where id = $1", [p.id]);
    return u.rows[0].id;
  });
  (await cookies()).delete(PENDING);
  await createSession(userId, true); // the code proved the email, so this first session needs no second step
  if (fd.get("trust") === "on") await trustDevice(userId);
  redirect("/app");
}

// A team member's password is made by the system and emailed to them (they change it on My account); client contacts
// still choose their own on the invitation page.
export async function acceptInvite(fd: FormData) {
  const token = str(fd, "token"), name = str(fd, "name");
  const inv = await one("select i.*, f.name as firm_name from invitations i join firms f on f.id = i.firm_id where i.token_hash = $1 and i.status = 'pending' and i.expires_at > now()", [sha256(token)]);
  if (!inv) redirect("/invite/expired");
  const self = `/invite/${token}`, team = inv.role !== "client_contact";
  const password = team ? newPassword() : String(fd.get("password") ?? "");
  if (!name) redirect(flash(self, "Enter your name.", "error"));
  if (!validPassword(password)) redirect(flash(self, "Use a password of at least 10 characters.", "error"));
  if (await one("select 1 from users where lower(email) = lower($1)", [inv.email])) redirect(flash(self, "This email already has an account. Sign in, or ask for an invitation to a different email.", "error"));
  if (inv.role !== "client_contact") {
    const active = Number((await one<{ n: number }>("select count(*) as n from memberships where firm_id = $1 and status = 'active'", [inv.firm_id]))!.n);
    const tier = await firmTier(inv.firm_id);
    if (!seatFree(tier, active)) redirect(flash(self, `${TIER_LABEL[tier]} plan seats are all taken at this firm. Ask your Firm Admin to move up a plan, then open this link again.`, "error"));
  }
  // The password goes out before the account exists: if it can't be emailed, nothing is created and the link still works.
  if (team && !(await send("email", inv.email, "account_password", passwordText(name, inv.firm_name, inv.email, password), { secret: password })))
    redirect(flash(self, "We couldn't email your password just now. Try again in a few minutes.", "error"));
  const userId = await tx(async (t) => {
    const u = await t.query<{ id: string }>("insert into users (name, email, password_hash, password_emailed_at) values ($1,$2,$3,$4) returning id", [name, inv.email.toLowerCase(), hashPassword(password), team ? new Date() : null]);
    const id = u.rows[0].id;
    if (inv.role === "client_contact") await t.query("update client_contacts set user_id = $2, status = 'active', name = $3 where id = $1", [inv.contact_id, id, name]);
    else await t.query("insert into memberships (firm_id, user_id, role) values ($1,$2,$3)", [inv.firm_id, id, inv.role]);
    await t.query("update invitations set status = 'accepted' where id = $1", [inv.id]);
    await audit({ id, firm_id: inv.firm_id, role: inv.role === "client_contact" ? undefined : inv.role, kind: inv.role === "client_contact" ? "contact" : "firm" }, "create", "user", id, { client_id: inv.client_id ?? undefined, details: { accepted_invitation: inv.role } }, t);
    return id;
  });
  await createSession(userId, true);
  if (team) redirect(flash("/app", `Welcome, ${name}. We've emailed your password to ${inv.email}. Use it to sign in next time; you can change it on My account.`));
  await toHome();
}

const APP = process.env.APP_URL ?? "http://localhost:3000";
const passwordText = (name: string, firm: string, email: string, password: string) =>
  `Welcome to ${firm} on DPO Copilot, ${name}.

Your account is ready. Sign in with:
Email: ${email}
Password: ${password}

You can change this password any time: open My account and use Change password. Keep this email private, and delete it once you have changed your password.

If you didn't accept an invitation to ${firm}, tell ${firm}'s Firm Admin.

To sign in, use the button below: ${APP}/sign-in`;

// Forgot password. The answer is the same whether or not the email has an account, so the form can't be used to find
// out who is registered. The link lasts 1 hour and works once; it only sets a new password, then the user signs in as
// usual (two-step sign-in still applies). Limits: 5 requests per IP and 3 emails per account in 15 minutes.
/** Who did it, for the activity log: the firm and role of the account (a password reset happens signed out). */
async function actorOf(id: string) {
  const m = await one("select firm_id, role from memberships where user_id = $1 and status = 'active'", [id]);
  const c = m ? null : await one("select firm_id from client_contacts where user_id = $1 and status = 'active'", [id]);
  return { id, firm_id: m?.firm_id ?? c?.firm_id ?? "", role: m?.role, kind: (m ? "firm" : c ? "contact" : "secretary") as "firm" | "contact" | "secretary" };
}
const RESET_SENT = "If that email belongs to an account, we've sent it a link to choose a new password. The link works once, for 1 hour. Check your spam folder if it hasn't arrived in a few minutes.";

export async function requestPasswordReset(fd: FormData) {
  const email = str(fd, "email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect(flash("/sign-in/forgot", "Enter the email you sign in with.", "error"));
  const ipKey = `reset|${await clientIp()}`;
  await q("delete from login_attempts where key = $1 and since < now() - interval '15 minutes'", [ipKey]);
  if (((await one<{ n: number }>("select n from login_attempts where key = $1", [ipKey]))?.n ?? 0) >= 5)
    redirect(flash("/sign-in/forgot", "Too many requests. Try again in 15 minutes.", "error"));
  await fail(ipKey);
  const u = await one(`select u.id, u.name, u.email from users u where lower(u.email) = $1 and u.status = 'active' and (u.platform_role = 'secretary'
    or exists (select 1 from memberships m where m.user_id = u.id and m.status = 'active')
    or exists (select 1 from client_contacts c where c.user_id = u.id and c.status = 'active'))`, [email]);
  const recent = u ? (await one<{ n: number }>("select count(*)::int as n from password_resets where user_id = $1 and created_at > now() - interval '15 minutes'", [u.id]))!.n : 0;
  if (u && recent < 3) {
    const token = newToken();
    await q("update password_resets set used_at = now() where user_id = $1 and used_at is null", [u.id]);
    await q("insert into password_resets (user_id, token_hash, expires_at) values ($1,$2, now() + interval '1 hour')", [u.id, sha256(token)]);
    await send("email", u.email, "password_reset", `Hello ${u.name},

Someone (we hope you) asked to reset the password for ${u.email} on ${INSTALL.name}. The link works once, for 1 hour.

If you didn't ask, ignore this email: your password stays the same.

To choose a new password, use the button below: ${APP}/reset-password/${token}`, { secret: token });
    await audit(await actorOf(u.id), "password_reset_requested", "user", u.id);
  }
  redirect(flash("/sign-in", RESET_SENT));
}

export async function resetPassword(fd: FormData) {
  const token = str(fd, "token"), next = String(fd.get("password") ?? ""), again = String(fd.get("confirm") ?? "");
  const self = `/reset-password/${encodeURIComponent(token)}`;
  const r = await one("select r.id, r.user_id, u.email, u.name from password_resets r join users u on u.id = r.user_id where r.token_hash = $1 and r.used_at is null and r.expires_at > now() and u.status = 'active'", [sha256(token)]);
  if (!r) redirect(self);
  if (!validPassword(next)) redirect(flash(self, "Use a password of at least 10 characters.", "error"));
  if (next !== again) redirect(flash(self, "The two passwords don't match.", "error"));
  const actor = await actorOf(r.user_id);
  await tx(async (t) => {
    const used = await t.query("update password_resets set used_at = now() where id = $1 and used_at is null returning id", [r.id]);
    if (!used.rows.length) return; // the same link submitted twice at once: only the first one counts
    await t.query("update password_resets set used_at = now() where user_id = $1 and used_at is null", [r.user_id]);
    await t.query("update users set password_hash = $2, password_emailed_at = null where id = $1", [r.user_id, hashPassword(next)]);
    await t.query("delete from sessions where user_id = $1", [r.user_id]);
    await t.query("delete from login_attempts where key like $1", [`${r.email.toLowerCase()}|%`]);
    await t.query("delete from trusted_devices where user_id = $1", [r.user_id]);
    await audit(actor, "update", "user", r.user_id, { details: { password_reset: true } }, t);
  });
  await send("email", r.email, "password_changed", `Hello ${r.name},

The password for ${r.email} on ${INSTALL.name} was just changed using a reset link. Everywhere you were signed in has been signed out, and trusted devices were forgotten.

If this wasn't you, reset your password again straight away from the sign-in page (Forgot your password?) and tell your firm administrator.

To sign in, use the button below: ${APP}/sign-in`);
  redirect(flash("/sign-in", "Password changed. Sign in with your new password."));
}

export async function signOut() {
  const u = await getUser();
  if (u) await audit(u, "logout", "user", u.id);
  await destroySession();
  redirect("/sign-in");
}
