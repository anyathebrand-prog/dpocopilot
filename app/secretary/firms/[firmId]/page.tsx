import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSecretary, ROLE_LABEL, PLAN_LABEL } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { fmtWAT } from "@/lib/rules";
import { TIER_LABEL, isTier } from "@/lib/firm-tiers";
import { seatsUsed } from "@/lib/subscription";
import { seatText } from "@/lib/firm-tiers";
import { Chip, Empty, PageHead } from "@/components/ui";

/** One firm's team, for the Secretary: who the firm has added (name, email, role, status) and who it has invited. */
export default async function FirmTeam({ params }: { params: Promise<{ firmId: string }> }) {
  await requireSecretary();
  const { firmId } = await params;
  const f = await one("select id, name, plan, tier from firms where id = $1", [/^[0-9a-f-]{36}$/.test(firmId) ? firmId : null]);
  if (!f) notFound();
  const members = await q(`select m.id, u.name, u.email, m.role, m.status, m.created_at, u.mfa_enabled
    from memberships m join users u on u.id = m.user_id where m.firm_id = $1
    order by (m.status = 'active') desc, case m.role when 'firm_admin' then 0 when 'lead_consultant' then 1 else 2 end, u.name`, [f.id]);
  const invites = await q(`select email, role, created_at, expires_at, expires_at <= now() as expired from invitations
    where firm_id = $1 and client_id is null and status = 'pending' order by created_at desc`, [f.id]);
  const active = members.filter((m) => m.status === "active").length;
  const tier = isTier(f.tier) ? f.tier : "starter";
  const plan = f.plan === "solo" ? PLAN_LABEL.solo : `${TIER_LABEL[tier]} plan (${seatText(tier).toLowerCase()})`;
  return (
    <>
      <nav className="meta" aria-label="Breadcrumb"><Link href="/secretary/firms">Firms and plans</Link> / {f.name}</nav>
      <PageHead title={`${f.name}: team`} sub={`${plan}. ${active} active member${active === 1 ? "" : "s"}${f.plan === "firm" ? `, ${await seatsUsed(f.id)} seats in use counting pending invitations` : ""}.`} />

      <h2>Members ({members.length})</h2>
      {members.length === 0 ? <Empty><p>No members.</p></Empty> : (
        <div className="cx-hscroll">
          <table className="register">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Two-step sign-in</th><th>Added</th></tr></thead>
            <tbody>{members.map((m) => (
              <tr key={m.id}>
                <td><b>{m.name}</b></td>
                <td data-label="Email"><a href={`mailto:${m.email}`}>{m.email}</a></td>
                <td data-label="Role">{ROLE_LABEL[m.role] ?? m.role}</td>
                <td data-label="Status"><Chip status={m.status === "active" ? "active" : "closed"} /> {m.status === "deactivated" && <span className="meta">Deactivated</span>}</td>
                <td data-label="Two-step sign-in" className="small">{m.mfa_enabled ? "App" : m.role === "firm_admin" ? "Email code" : "Off"}</td>
                <td data-label="Added" className="small">{fmtWAT(m.created_at)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {f.plan === "firm" && (
        <>
          <h2>Pending invitations ({invites.length})</h2>
          {invites.length === 0 ? <p className="meta">None.</p> : (
            <div className="cx-hscroll">
              <table className="register">
                <thead><tr><th>Email</th><th>Role</th><th>Invited</th><th>Expires</th></tr></thead>
                <tbody>{invites.map((i, k) => (
                  <tr key={k}>
                    <td>{i.email}</td>
                    <td data-label="Role">{ROLE_LABEL[i.role] ?? i.role}</td>
                    <td data-label="Invited" className="small">{fmtWAT(i.created_at)}</td>
                    <td data-label="Expires" className="small">{i.expired ? <span className="meta">Expired {fmtWAT(i.expires_at)}</span> : fmtWAT(i.expires_at)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
