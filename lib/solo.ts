import { q } from "./db";
import { send } from "./auth";

const BASE = () => process.env.APP_URL ?? "http://localhost:3000";

/** In-app notification + email to a firm's active members (optionally only some roles). */
export async function notifyFirm(firmId: string, kind: string, message: string, link: string, roles?: string[]) {
  const people = await q<{ user_id: string; email: string }>(`select m.user_id, u.email from memberships m join users u on u.id = m.user_id
    where m.firm_id = $1 and m.status = 'active' and ($2::text[] is null or m.role = any($2))`, [firmId, roles ?? null]);
  for (const p of people) {
    await q("insert into notifications (firm_id, recipient_user_id, kind, message, link) values ($1,$2,$3,$4,$5)", [firmId, p.user_id, kind, message, link]);
    await send("email", p.email, kind, `${message} Log in to view: ${BASE()}${link}`);
  }
}
export const REVIEWERS = ["firm_admin", "lead_consultant"];

/**
 * A Solo DPO leaves a DPCO that is no longer available (its subscription has lapsed past grace, or was never paid) to choose a new one.
 * The work tied to the old DPCO is cleared: every task in the Solo DPO's workspace is deleted, proposal reviews are reset so the new
 * DPCO reviews them afresh, and clients the old DPCO added go back to it with all their records (kept, as NDPA records must be).
 * Clients from the Solo DPO's own accepted proposals, the proposals themselves and wallet history (money already earned) stay.
 */
export async function leaveDpco(soloFirmId: string) {
  const { tx } = await import("./db");
  return tx(async (t) => {
    const tasks = await t.query("delete from tasks where firm_id = $1 returning id", [soloFirmId]);
    await t.query("update proposals set review_status = null, review_note = null, reviewed_by = null, reviewed_at = null where firm_id = $1 and review_status is not null", [soloFirmId]);
    const old = (await t.query<{ dpco_firm_id: string | null }>("select dpco_firm_id from firms where id = $1", [soloFirmId])).rows[0]?.dpco_firm_id;
    const back = old ? (await t.query<{ id: string }>("select id from clients where firm_id = $1 and added_by_dpco = $2", [soloFirmId, old])).rows.map((r) => r.id) : [];
    if (back.length) {
      await t.query("delete from client_assignments where client_id = any($1)", [back]);
      // Every table that holds both firm_id and client_id moves with the client (the audit trail stays as it was written).
      const tables = await t.query<{ table_name: string }>(`select c1.table_name from information_schema.columns c1 join information_schema.columns c2
        on c2.table_schema = c1.table_schema and c2.table_name = c1.table_name and c2.column_name = 'client_id'
        join information_schema.tables tb on tb.table_schema = c1.table_schema and tb.table_name = c1.table_name and tb.table_type = 'BASE TABLE'
        where c1.table_schema = current_schema() and c1.column_name = 'firm_id' and c1.table_name not in ('audit_events')`);
      for (const { table_name } of tables.rows) await t.query(`update "${table_name}" set firm_id = $1 where client_id = any($2)`, [old, back]);
      await t.query("update clients set firm_id = $1, added_by_dpco = null where id = any($2)", [old, back]);
    }
    await t.query("update firms set dpco_firm_id = null, dpco_status = null where id = $1", [soloFirmId]);
    return { tasks: tasks.rows.length, clients: back.length };
  });
}

/** Work a Solo DPO has from their DPCO: clients it added to the Solo DPO's workspace, and tasks on those clients
 *  (or any task its people created there). The Solo DPO's own clients and tasks don't count. */
export async function workFromDpco(soloFirmId: string, dpcoFirmId: string) {
  const r = await q<{ tasks: number; clients: number }>(`select
      (select count(*)::int from tasks t join clients c on c.id = t.client_id where t.firm_id = $1
        and (c.added_by_dpco = $2 or exists (select 1 from memberships m where m.user_id = t.created_by and m.firm_id = $2))) as tasks,
      (select count(*)::int from clients c where c.firm_id = $1 and c.added_by_dpco = $2) as clients`, [soloFirmId, dpcoFirmId]);
  return r[0] ?? { tasks: 0, clients: 0 };
}

/** Why a Solo DPO can't change DPCO now, or null if they can: while waiting for approval they always can;
 *  once approved, only until the DPCO has sent them work (a task or a client). */
export async function changeBlock(u: { firm_id: string; dpco_firm_id?: string | null; dpco_status?: string | null; dpco_name?: string | null }) {
  if (!u.dpco_firm_id || u.dpco_status !== "approved") return null;
  const w = await workFromDpco(u.firm_id, u.dpco_firm_id);
  if (!w.tasks && !w.clients) return null;
  const what = [w.tasks && `${w.tasks} task${w.tasks === 1 ? "" : "s"}`, w.clients && `${w.clients} client${w.clients === 1 ? "" : "s"}`].filter(Boolean).join(" and ");
  return `${u.dpco_name ?? "Your DPCO"} has already given you work (${what}), so you can't change DPCO yourself. Ask them to release you, or contact DPO Copilot support.`;
}

/** Move a Solo DPO's request to another DPCO: they wait for the new DPCO's approval. Proposals waiting for the old DPCO's review
 *  go back to draft (approved ones stay approved) and the old DPCO's invoice share is reset. Both DPCOs are told. */
export async function switchDpco(u: { id: string; name: string; firm_id: string; firm_name: string; dpco_firm_id?: string | null; dpco_name?: string | null }, to: { id: string; name: string }) {
  const { tx } = await import("./db");
  const { audit } = await import("./auth");
  await tx(async (t) => {
    await t.query("update firms set dpco_firm_id = $2, dpco_status = 'pending', solo_share_pct = 0 where id = $1", [u.firm_id, to.id]);
    await t.query("update proposals set review_status = null where firm_id = $1 and review_status = 'submitted'", [u.firm_id]);
    await audit({ id: u.id, firm_id: u.firm_id, role: "firm_admin", kind: "firm" }, "update", "firm", u.firm_id, { firm_id: u.firm_id, details: { dpco_firm_id: to.id, dpco_status: "pending", changed_from: u.dpco_firm_id ?? null } }, t);
  });
  if (u.dpco_firm_id) await notifyFirm(u.dpco_firm_id, "solo_decision", `${u.name} (${u.firm_name}), a Solo DPO, has chosen to work under another DPCO and is no longer working under you.`, "/app/solo-dpos", REVIEWERS);
  await notifyFirm(to.id, "solo_request", `${u.name} (${u.firm_name}), a Solo DPO, has asked to work under ${to.name}. Approve or decline the request.`, "/app/solo-dpos", REVIEWERS);
}

/** DPCO firms a Solo DPO can choose: those whose workspace is open (subscription active or in grace, or no subscription fee applies). */
export async function availableDpcos(excludeFirmId: string) {
  const { feesOn } = await import("./subscription");
  const { subState } = await import("./subscription-math");
  const { todayWAT } = await import("./rules");
  const firms = await q<{ id: string; name: string; e: string | null }>("select id, name, subscription_ends::text as e from firms where plan = 'firm' and archived_at is null and id <> $1 order by name", [excludeFirmId]);
  if (!(await feesOn())) return firms;
  const today = todayWAT();
  return firms.filter((f) => ["active", "grace"].includes(subState(f.e, today)));
}
