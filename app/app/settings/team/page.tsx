import Link from "next/link";
import { redirect } from "next/navigation";
import { requireFirmRole, requireFirmPlan, audit, ROLE_LABEL } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { invite } from "@/lib/invites";
import { str, flash } from "@/lib/form";
import { fmtWAT } from "@/lib/rules";
import { Flash, Field, Hidden, Chip, PageHead, Banner } from "@/components/ui";
import { Submit } from "@/components/client";
import { seatBlock, seatsUsed } from "@/lib/subscription";
import { TIER_LABEL, TIER_SEATS } from "@/lib/firm-tiers";

async function inviteMember(fd: FormData) {
  "use server";
  await requireFirmPlan("Team seats");
  const u = await requireFirmRole("firm_admin");
  const email = str(fd, "email").toLowerCase(), role = str(fd, "role");
  if (!/^\S+@\S+\.\S+$/.test(email) || !ROLE_LABEL[role]) redirect(flash("/app/settings/team", "Enter an email and choose a role.", "error"));
  const taken = await one<{ status: string; name: string; mine: boolean }>("select m.status, us.name, m.firm_id = $2 as mine from users us left join memberships m on m.user_id = us.id where lower(us.email) = $1", [email, u.firm_id]);
  if (taken?.mine && taken.status === "deactivated") redirect(flash("/app/settings/team", `${taken.name} is a deactivated member with this email. Open their page to reactivate them, or delete them to invite this email afresh.`, "error"));
  if (taken) redirect(flash("/app/settings/team", "This email already has an account.", "error"));
  // A new invitation to an address already invited replaces it, so it takes no extra seat.
  const again = await one("select 1 from invitations where firm_id = $1 and email = $2 and client_id is null and status = 'pending' and expires_at > now()", [u.firm_id, email]);
  const block = again ? null : await seatBlock(u.firm_id);
  if (block) redirect(flash("/app/settings/team", block, "error"));
  await invite({ firm_id: u.firm_id, email, role, invited_by: u.id });
  await audit(u, "invite", "membership", null, { details: { role } });
  redirect(flash("/app/settings/team", `Invitation sent to ${email}`));
}

async function invitationAction(fd: FormData) {
  "use server";
  const u = await requireFirmRole("firm_admin");
  const inv = await one("select * from invitations where id = $1 and firm_id = $2 and status = 'pending' and client_id is null", [str(fd, "invitation_id"), u.firm_id]);
  if (!inv) redirect("/app/settings/team");
  if (str(fd, "op") === "resend") await invite({ firm_id: u.firm_id, email: inv.email, role: inv.role, invited_by: u.id });
  else await q("update invitations set status = 'revoked' where id = $1", [inv.id]);
  redirect(flash("/app/settings/team", str(fd, "op") === "resend" ? "Invitation sent again" : "Invitation revoked"));
}

export default async function Team({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireFirmRole("firm_admin");
  if (u.plan === "solo") redirect("/app"); // not part of the Solo DPO workspace
  const sp = await searchParams;
  const members = await q(`select m.id, m.role, m.status, u.name, u.email, u.mfa_enabled, (select count(*)::int from client_assignments a where a.membership_id = m.id) as clients
    from memberships m join users u on u.id = m.user_id where m.firm_id = $1 order by m.status, u.name`, [u.firm_id]);
  const pending = await q("select * from invitations where firm_id = $1 and client_id is null and status = 'pending' order by created_at desc", [u.firm_id]);
  const tier = u.tier ?? "starter", limit = TIER_SEATS[tier], used = await seatsUsed(u.firm_id), full = limit !== null && used >= limit;
  return (
    <>
      <PageHead title="Team" sub={<>{TIER_LABEL[tier]} plan: <b>{limit === null ? `${used} seats in use (unlimited)` : `${used} of ${limit} team seats in use`}</b>, counting active members and pending invitations. <Link href="/subscription">{limit === null ? "Manage plan" : "Change plan"}</Link></>} />
      <Flash sp={sp} />
      <div className="tbl-wrap"><table className="register">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th className="num">Assigned clients</th></tr></thead>
        <tbody>{members.map((m) => (
          <tr key={m.id}>
            <td><Link href={`/app/settings/team/${m.id}`}>{m.name}</Link></td>
            <td data-label="Email">{m.email}</td>
            <td data-label="Role">{ROLE_LABEL[m.role]}</td>
            <td data-label="Status"><Chip status={m.status === "active" ? "active" : "closed"} /> {m.status === "deactivated" && <span className="meta">Deactivated</span>}{m.status === "active" && !m.mfa_enabled && m.role !== "firm_admin" && <span className="meta"> No two-step sign-in</span>}</td>
            <td data-label="Assigned clients" className="num">{m.role === "associate" ? m.clients : "All"}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {pending.length > 0 && (
        <>
          <h3>Pending invitations</h3>
          {pending.map((p) => (
            <form key={p.id} action={invitationAction} className="rule-row info">
              <Hidden values={{ invitation_id: p.id }} />
              <span>{p.email} · {ROLE_LABEL[p.role]} <span className="meta">· expires {fmtWAT(p.expires_at)}</span></span>
              <span className="row"><Submit className="btn quiet" name="op" value="resend">Send again</Submit><Submit className="btn quiet" name="op" value="revoke">Revoke</Submit></span>
            </form>
          ))}
        </>
      )}
      {full && <Banner kind="warn">All {limit} seats on your {TIER_LABEL[tier]} plan are taken. Revoke a pending invitation, deactivate a member, or <Link href="/subscription">move up a plan</Link> to invite someone new.</Banner>}
      <form action={inviteMember} className="panel" style={{ maxWidth: 640, marginTop: 32 }}>
        <h3>Invite a team member</h3>
        <Field label="Email" required><input type="email" name="email" required /></Field>
        <Field label="Role" help="Associates only see clients they are assigned to and cannot approve.">
          <select name="role" defaultValue="associate">{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </Field>
        <Submit>Send invitation</Submit>
      </form>
    </>
  );
}
