// A company that signed up on its own asks a DPCO to look after its compliance (lib/auth-actions.ts companySignUp).
// It picks a DPCO already on DPO Copilot, or invites one by email (the request waits until that DPCO signs up with the
// email). The DPCO accepts or declines from its dashboard; on Accept the client and all its records move to the DPCO,
// with the subscription the company already paid for, and the DPCO renews it after that.
import { q, one, tx } from "./db";
import { audit, send, type User } from "./auth";
import { notifyFirm, REVIEWERS } from "./solo";
import { moveClients } from "./move-clients";
import { INSTALL } from "./install";

const APP = () => process.env.APP_URL ?? "http://localhost:3000";

export type DpcoRequest = { id: string; client_id: string; company_firm_id: string; dpco_firm_id: string | null; dpco_name: string | null; invite_email: string | null; invite_name: string | null; status: string; created_at: string };

/** The company's open request, if any. */
export const openRequest = (clientId: string) => one<DpcoRequest>(`select r.*, f.name as dpco_name from dpco_requests r left join firms f on f.id = r.dpco_firm_id
  where r.client_id = $1 and r.status = 'pending' order by r.created_at desc limit 1`, [clientId]);

/** The latest answered request (to say a DPCO declined). */
export const lastAnswer = (clientId: string) => one<DpcoRequest & { decided_at: string }>(`select r.*, coalesce(f.name, r.invite_name) as dpco_name from dpco_requests r left join firms f on f.id = r.dpco_firm_id
  where r.client_id = $1 and r.status in ('declined','accepted') order by r.decided_at desc limit 1`, [clientId]);

const company = (u: User) => one<{ name: string }>("select name from clients where id = $1", [u.client_id]);

/** Ask a DPCO firm on DPO Copilot. */
export async function askDpco(u: User, dpco: { id: string; name: string }) {
  const c = (await company(u))!;
  const r = await one<{ id: string }>("insert into dpco_requests (client_id, company_firm_id, dpco_firm_id, requested_by) values ($1,$2,$3,$4) returning id", [u.client_id, u.firm_id, dpco.id, u.id]);
  await audit(u, "create", "dpco_request", r!.id, { client_id: u.client_id, details: { dpco_firm_id: dpco.id } });
  await notifyFirm(dpco.id, "dpco_request", `${c.name} has asked ${dpco.name} to be its DPCO on ${INSTALL.name}. Accept or decline the request on your dashboard.`, "/app", REVIEWERS);
}

/** Invite a DPCO by email. If the email already belongs to someone at a DPCO firm here, the request goes straight to that firm. */
export async function inviteDpco(u: User, name: string, email: string) {
  const c = (await company(u))!;
  const firm = await one<{ id: string; name: string }>(`select f.id, f.name from users us join memberships m on m.user_id = us.id and m.status = 'active'
    join firms f on f.id = m.firm_id where lower(us.email) = $1 and us.status = 'active' and f.plan = 'firm' and f.archived_at is null and f.deleted_at is null`, [email]);
  if (firm) return askDpco(u, firm).then(() => firm.name);
  const r = await one<{ id: string }>("insert into dpco_requests (client_id, company_firm_id, invite_email, invite_name, requested_by) values ($1,$2,$3,$4,$5) returning id", [u.client_id, u.firm_id, email, name, u.id]);
  await audit(u, "create", "dpco_request", r!.id, { client_id: u.client_id, details: { invite_email: email } });
  await send("email", email, "dpco_invite", `${u.name} at ${c.name} would like ${name} to be their DPCO (Data Protection Compliance Organisation) on ${INSTALL.name}, where ${c.name} keeps its data protection compliance records.

To accept, create your firm's workspace with this email address (${email}); ${c.name}'s request will be waiting on your dashboard. If you weren't expecting this, you can ignore it.

To create your firm's workspace, use the button below: ${APP()}/sign-up`);
  return null;
}

export async function cancelRequest(u: User, id: string) {
  const r = await one("update dpco_requests set status = 'cancelled', decided_by = $3, decided_at = now() where id = $1 and client_id = $2 and status = 'pending' returning dpco_firm_id", [id, u.client_id, u.id]);
  if (r) await audit(u, "update", "dpco_request", id, { client_id: u.client_id, details: { status: "cancelled" } });
}

/** Requests waiting for this DPCO, with what it needs to decide. */
export const requestsFor = (firmId: string) => q(`select r.id, r.created_at, c.id as client_id, c.name, c.sector, c.size, c.departments_count, c.data_subjects_count, c.website,
    c.subscription_ends::text as ends, us.name as asked_by, us.email as asked_email
  from dpco_requests r join clients c on c.id = r.client_id join users us on us.id = r.requested_by
  where r.dpco_firm_id = $1 and r.status = 'pending' and c.firm_id = r.company_firm_id order by r.created_at`, [firmId]);

const tellCompany = async (clientId: string, text: string) => {
  for (const k of await q<{ email: string }>("select email from client_contacts where client_id = $1 and status = 'active'", [clientId]))
    await send("email", k.email, "dpco_answer", `${text} Log in to view: ${APP()}/portal`);
};

/** The DPCO accepts: the client and its records move into its workspace, assigned to the person who accepted. */
export async function acceptRequest(u: User, id: string) {
  const done = await tx(async (t) => {
    const r = (await t.query(`select r.*, c.name from dpco_requests r join clients c on c.id = r.client_id
      where r.id = $1 and r.dpco_firm_id = $2 and r.status = 'pending' and c.firm_id = r.company_firm_id for update of r`, [id, u.firm_id])).rows[0];
    if (!r) return null;
    await moveClients(t, [r.client_id], u.firm_id);
    if (u.membership_id) await t.query("insert into client_assignments (client_id, membership_id) values ($1,$2) on conflict do nothing", [r.client_id, u.membership_id]);
    await t.query("update dpco_requests set status = 'accepted', decided_by = $2, decided_at = now() where id = $1", [id, u.id]);
    await t.query("update dpco_requests set status = 'cancelled', decided_at = now() where client_id = $1 and status = 'pending'", [r.client_id]);
    await t.query("update firms set deleted_at = now() where id = $1 and plan = 'company'", [r.company_firm_id]); // empty now: the company's own holding firm
    await audit(u, "update", "client", r.client_id, { client_id: r.client_id, details: { accepted_dpco_request: id, from_company_firm: r.company_firm_id } }, t);
    return { clientId: r.client_id as string, name: r.name as string };
  });
  if (done) await tellCompany(done.clientId, `${u.firm_name} has accepted your request and is now ${done.name}'s DPCO on ${INSTALL.name}. Everything you've recorded is with them, and the time you've paid for carries over.`);
  return done;
}

export async function declineRequest(u: User, id: string) {
  const r = await one<{ client_id: string }>("update dpco_requests set status = 'declined', decided_by = $3, decided_at = now() where id = $1 and dpco_firm_id = $2 and status = 'pending' returning client_id", [id, u.firm_id, u.id]);
  if (!r) return false;
  await audit(u, "update", "dpco_request", id, { firm_id: u.firm_id, details: { status: "declined" } });
  await tellCompany(r.client_id, `${u.firm_name} has declined your request to be your DPCO. You can ask another DPCO from your portal.`);
  return true;
}
