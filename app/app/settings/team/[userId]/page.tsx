import Link from "next/link";
import { seatBlock } from "@/lib/subscription";
import { redirect } from "next/navigation";
import { requireFirmRole, audit, ROLE_LABEL, forgetDevices } from "@/lib/auth";
import { q, one, tx } from "@/lib/db";
import { str, all, flash } from "@/lib/form";
import { fmtWAT } from "@/lib/rules";
import { Flash, Field, Hidden, Chip } from "@/components/ui";
import { Submit, Confirm } from "@/components/client";

async function member(fd: FormData) {
  const u = await requireFirmRole("firm_admin");
  const m = await one("select m.*, u.name from memberships m join users u on u.id = m.user_id where m.id = $1 and m.firm_id = $2", [str(fd, "membership_id"), u.firm_id]);
  if (!m) redirect("/forbidden");
  return { u, m, back: `/app/settings/team/${m.id}` };
}

/** The member's % of each paid invoice of the clients they're assigned to (credited to their wallet). */
async function saveEarning(fd: FormData) {
  "use server";
  const { u, m, back } = await member(fd);
  const pct = Number(str(fd, "earning_pct") || 0);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) redirect(flash(back, "Enter a percentage between 0 and 100.", "error"));
  await q("update memberships set earning_pct = $2 where id = $1", [m.id, Math.round(pct * 100) / 100]);
  await audit(u, "update", "membership", m.id, { details: { earning_pct: pct } });
  redirect(flash(back, `Share of paid invoices set to ${pct}%`));
}

/** FLAG-16 default: a firm always keeps at least one active Firm Admin. */
async function lastAdmin(firmId: string, membershipId: string) {
  const r = await one<{ n: number }>("select count(*)::int as n from memberships where firm_id = $1 and role = 'firm_admin' and status = 'active' and id <> $2", [firmId, membershipId]);
  return r!.n === 0;
}

async function changeRole(fd: FormData) {
  "use server";
  const { u, m, back } = await member(fd);
  const role = str(fd, "role");
  if (!ROLE_LABEL[role]) redirect(back);
  if (m.role === "firm_admin" && role !== "firm_admin" && await lastAdmin(u.firm_id, m.id)) redirect(flash(back, "The firm needs at least one Firm Admin. Make someone else a Firm Admin first.", "error"));
  await q("update memberships set role = $2 where id = $1", [m.id, role]);
  await audit(u, "role_change", "membership", m.id, { details: { from: m.role, to: role } });
  redirect(flash(back, `Role changed to ${ROLE_LABEL[role]}`));
}

async function saveAssignments(fd: FormData) {
  "use server";
  const { u, m, back } = await member(fd);
  const ids = all(fd, "client");
  await tx(async (t) => {
    await t.query("delete from client_assignments where membership_id = $1", [m.id]);
    for (const c of ids) await t.query("insert into client_assignments (client_id, membership_id) select id, $2 from clients where id = $1 and firm_id = $3", [c, m.id, u.firm_id]);
    await audit(u, "update", "client_assignments", m.id, { details: { clients: ids.length } }, t);
  });
  redirect(flash(back, "Client assignments saved. Access changed immediately."));
}

async function setActive(fd: FormData) {
  "use server";
  const { u, m, back } = await member(fd);
  const activate = str(fd, "op") === "activate";
  if (!activate && m.role === "firm_admin" && await lastAdmin(u.firm_id, m.id)) redirect(flash(back, "You can't deactivate the only Firm Admin.", "error"));
  if (activate && m.status !== "active") { const block = await seatBlock(u.firm_id); if (block) redirect(flash(back, block, "error")); }
  await tx(async (t) => {
    await t.query("update memberships set status = $2 where id = $1", [m.id, activate ? "active" : "deactivated"]);
    if (!activate) { await t.query("delete from sessions where user_id = $1", [m.user_id]); await forgetDevices(m.user_id, t); }
    await audit(u, activate ? "update" : "deactivate", "membership", m.id, { details: { status: activate ? "active" : "deactivated" } }, t);
  });
  redirect(flash(back, activate ? `${m.name} reactivated` : `${m.name} deactivated and signed out everywhere`));
}

/** Money still owed to the member by this firm: wallet credits less withdrawals that weren't rejected. */
async function owed(firmId: string, userId: string) {
  const r = await one<{ n: string }>(`select coalesce((select sum(amount) from wallet_entries where user_id = $1 and payer_firm_id = $2), 0)
    - coalesce((select sum(amount) from withdrawals where user_id = $1 and payer_firm_id = $2 and status <> 'rejected'), 0) as n`, [userId, firmId]);
  const pending = await one("select 1 from withdrawals where user_id = $1 and payer_firm_id = $2 and status = 'pending'", [userId, firmId]);
  return { balance: Number(r?.n ?? 0), pending: !!pending };
}

/** Delete a deactivated member for good: they leave the firm and their email is free to invite again.
 *  The account row stays (its id is on the audit log, approvals and versions), with its email moved to a placeholder,
 *  its password, two-step secret and bank details cleared, so the past still shows who did what. */
async function removeMember(fd: FormData) {
  "use server";
  const { u, m, back } = await member(fd);
  if (m.status !== "deactivated") redirect(flash(back, "Deactivate this member before deleting them.", "error"));
  if (m.user_id === u.id) redirect(flash(back, "You can't delete yourself.", "error"));
  const w = await owed(u.firm_id, m.user_id);
  if (w.pending || w.balance > 0) redirect(flash(back, `${m.name} still has ${w.pending ? "a pending withdrawal" : `₦${w.balance.toLocaleString("en-NG")} in their wallet`}. Settle it before deleting them.`, "error"));
  const other = await one("select 1 from client_contacts where user_id = $1 union all select 1 from users where id = $1 and platform_role <> 'none'", [m.user_id]);
  await tx(async (t) => {
    await t.query("update tasks set assignee_membership_id = null where assignee_membership_id = $1", [m.id]);
    await t.query("delete from memberships where id = $1", [m.id]); // client assignments go with it
    await t.query("delete from sessions where user_id = $1", [m.user_id]);
    await forgetDevices(m.user_id, t);
    if (!other) await t.query(`update users set email = 'removed-' || id || '@deleted.invalid', status = 'deactivated', password_hash = '!removed',
      mfa_secret = null, mfa_enabled = false, bank_name = null, bank_account_number = null, bank_account_name = null where id = $1`, [m.user_id]);
    await audit(u, "delete", "membership", m.id, { details: { name: m.name, role: m.role, email_freed: !other } }, t);
  });
  redirect(flash("/app/settings/team", other
    ? `${m.name} deleted from the team. Their sign-in account is kept because it is also used elsewhere on DPO Copilot.`
    : `${m.name} deleted from the team. You can invite their email address again.`));
}

export default async function Member({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { userId } = await params;
  const sp = await searchParams;
  const u = await requireFirmRole("firm_admin");
  const m = await one("select m.*, us.name, us.email, us.mfa_enabled from memberships m join users us on us.id = m.user_id where m.id = $1 and m.firm_id = $2", [/^[0-9a-f-]{36}$/.test(userId) ? userId : null, u.firm_id]);
  if (!m) redirect("/forbidden");
  const clients = await q(`select c.id, c.name, exists (select 1 from client_assignments a where a.client_id = c.id and a.membership_id = $2) as assigned
    from clients c where c.firm_id = $1 and c.archived_at is null order by c.name`, [u.firm_id, m.id]);
  const activity = await q("select occurred_at, action, entity_type from audit_events where firm_id = $1 and actor_user_id = $2 order by occurred_at desc limit 10", [u.firm_id, m.user_id]);
  const openTasks = await one<{ n: number }>("select count(*)::int as n from tasks where assignee_membership_id = $1 and status = 'open'", [m.id]);
  const h = <Hidden values={{ membership_id: m.id }} />;
  return (
    <>
      <nav className="meta" aria-label="Breadcrumb"><Link href="/app/settings/team">Team</Link> / {m.name}</nav>
      <h1 style={{ marginTop: 8 }}>{m.name}</h1>
      <p className="meta">{m.email} · {ROLE_LABEL[m.role]} · Two-step sign-in {m.mfa_enabled ? "by app" : m.role === "firm_admin" ? "by email code" : "off"} · <Chip status={m.status === "active" ? "active" : "closed"} /></p>
      <Flash sp={sp} />
      <div className="with-rail">
        <div>
          <form action={changeRole} className="panel">{h}
            <h3>Role</h3>
            <Field label="Role"><select name="role" defaultValue={m.role}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Submit className="btn secondary">Change role</Submit>
          </form>
          <form action={saveEarning} className="panel">{h}
            <h3>Share of paid invoices</h3>
            <Field label="Percentage" help="Of each paid invoice (before VAT) of the clients this person is assigned to. Goes to their wallet; 0 for none.">
              <input type="number" name="earning_pct" min={0} max={100} step="0.01" defaultValue={Number(m.earning_pct ?? 0)} style={{ width: 120 }} />
            </Field>
            <Submit className="btn secondary">Save</Submit>
          </form>
          <form action={saveAssignments} className="panel">{h}
            <h3>Assigned clients</h3>
            <p className="meta">{m.role === "associate" ? "Associates only see these clients." : "Firm Admins and Lead Consultants see every client; assignment decides who gets alerts."}</p>
            {clients.map((c) => <label key={c.id} className="check"><input type="checkbox" name="client" value={c.id} defaultChecked={c.assigned} />{c.name}</label>)}
            {!clients.length && <p className="meta">No clients yet.</p>}
            <Submit className="btn secondary">Save assignments</Submit>
          </form>
        </div>
        <aside>
          <section className="panel">
            <h3>Recent activity</h3>
            {activity.length ? activity.map((a, i) => <p key={i} className="small">{fmtWAT(a.occurred_at)}: {a.action} {a.entity_type.replace(/_/g, " ")}</p>) : <p className="meta">None.</p>}
          </section>
          <section className="panel">
            {m.status === "active" ? (
              <>
                {openTasks!.n > 0 && <p className="why">{openTasks!.n} open tasks are assigned to {m.name}. Reassign them on the Tasks page.</p>}
                {m.user_id !== u.id && <Confirm action={setActive} title={`Deactivate ${m.name}?`} body="They are signed out everywhere and can't sign in. Their records and history are kept." label="Deactivate">{h}<input type="hidden" name="op" value="deactivate" /></Confirm>}
                {m.user_id === u.id && <p className="why">You can&apos;t deactivate yourself.</p>}
              </>
            ) : (
              <>
                <form action={setActive}>{h}<input type="hidden" name="op" value="activate" /><Submit className="btn secondary">Reactivate</Submit></form>
                {m.user_id !== u.id && (
                  <div style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--line, rgba(127,127,127,.25))" }}>
                    <h3 style={{ marginTop: 0 }}>Delete member</h3>
                    <p className="meta">Removes {m.name} from the firm for good, so you can invite {m.email} again. Records they worked on keep their name in the history.</p>
                    <Confirm action={removeMember} title={`Delete ${m.name} permanently?`} body={`They are removed from the firm and their client assignments and open tasks are cleared. Past records keep their name. You can invite ${m.email} again as a new member. This can't be undone.`} label="Delete permanently">{h}</Confirm>
                  </div>
                )}
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
