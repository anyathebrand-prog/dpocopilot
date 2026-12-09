import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSecretary, audit, ROLE_LABEL, PLAN_LABEL, type Plan } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { fmtWAT, fmtDate, todayWAT } from "@/lib/rules";
import { TIERS, TIER_LABEL, TIER_SEATS, isTier } from "@/lib/firm-tiers";
import { seatsUsed } from "@/lib/subscription";
import { seatText } from "@/lib/firm-tiers";
import { str, flash } from "@/lib/form";
import { Chip, Empty, PageHead, Flash, Hidden, Field } from "@/components/ui";
import { Submit } from "@/components/client";
import { fillDemo } from "@/lib/demo";
import { licensedDpcos } from "@/lib/ndpc";
import { matchDpco, NDPC_LABEL } from "@/lib/ndpc-match";

const firmOf = (fd: FormData) => one("select id, name, plan, tier, dpco_firm_id, subscription_ends::text as sub_ends from firms where id = $1", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);

/**
 * Plan and subscription in one form. Fields for the plan the firm was on apply only if the plan isn't being changed
 * (a DPCO firm's tier and subscription end; a Solo DPO's DPCO). A tier change keeps existing members; the seat limit applies to new invitations.
 */
async function save(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await firmOf(fd);
  if (!f) redirect("/secretary/firms");
  const back = `/secretary/firms/${f.id}`, plan = str(fd, "plan") as Plan;
  if (!PLAN_LABEL[plan]) redirect(back);
  const done: string[] = [], details: Record<string, unknown> = {};
  if (plan !== f.plan) {
    await q("update firms set plan = $2 where id = $1", [f.id, plan]);
    Object.assign(details, { plan, was: f.plan }); done.push(`now on the ${PLAN_LABEL[plan]} plan`);
  } else if (plan === "firm") {
    const tier = str(fd, "tier"), end = str(fd, "ends");
    if (isTier(tier) && tier !== (f.tier ?? "starter")) {
      await q("update firms set tier = $2 where id = $1", [f.id, tier]);
      Object.assign(details, { tier, was_tier: f.tier }); done.push(`now on the ${TIER_LABEL[tier]} plan`);
    }
    if (end && !/^\d{4}-\d{2}-\d{2}$/.test(end)) redirect(flash(back, "Enter the subscription end as a date.", "error"));
    if ((end || null) !== (f.sub_ends ?? null)) { // a payment made outside Paystack, or an extension; empty = must pay
      await q("update firms set subscription_ends = $2 where id = $1", [f.id, end || null]);
      details.subscription_ends = end || null; done.push(end ? `subscription now ends on ${fmtDate(end)}` : "must pay before using its workspace");
    }
  } else {
    const id = str(fd, "dpco_firm_id");
    const d = id ? await one("select id, name from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(id) ? id : null]) : null;
    if (id && !d) redirect(back);
    if ((d?.id ?? null) !== (f.dpco_firm_id ?? null)) {
      await q("update firms set dpco_firm_id = $2, dpco_status = $3 where id = $1", [f.id, d?.id ?? null, d ? "approved" : null]); // set by the Secretary: approved
      details.dpco_firm_id = d?.id ?? null; done.push(d ? `now works with ${d.name}` : "will choose its DPCO at next sign-in");
    }
  }
  if (done.length) await audit(u, "update", "firm", f.id, { firm_id: f.id, details });
  redirect(flash(back, done.length ? `${f.name} ${done.join("; ")}.` : "Nothing changed."));
}

/** Check a DPCO firm against NDPC's list of licensed DPCOs again (after an expired licence is renewed, or NDPC was down at sign-up). */
async function checkNdpc(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await firmOf(fd);
  if (!f || f.plan !== "firm") redirect("/secretary/firms");
  const back = `/secretary/firms/${f.id}`;
  let r: ReturnType<typeof matchDpco>;
  try { r = matchDpco(await licensedDpcos(), f.name); }
  catch { redirect(flash(back, `NDPC's site couldn't be reached, so ${f.name} wasn't checked. Try again later.`, "error")); }
  const status = !r.match ? "not_listed" : /^active$/i.test(r.match.status) ? "active" : "expired";
  await q("update firms set ndpc_dpco_status = $2, ndpc_dpco_name = $3, ndpc_checked_at = now() where id = $1", [f.id, status, r.match?.name ?? null]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { ndpc_dpco_status: status } });
  redirect(flash(back, r.match ? `${f.name} is on NDPC's DPCO list as ${r.match.name} (${r.match.status}).`
    : `${f.name} isn't on NDPC's DPCO list.${r.close.length ? ` Closest listed: ${r.close.join("; ")}.` : ""}`, r.match && status === "active" ? undefined : "error"));
}

/** Load sample clients and records into a DPCO for a sales demo; opens its subscription for 30 days if it has none. */
async function demoData(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await firmOf(fd);
  if (!f || f.plan !== "firm") redirect("/secretary/firms");
  const n = await fillDemo(f.id);
  if (!f.sub_ends) await q("update firms set subscription_ends = ((now() + interval '1 hour')::date + 30) where id = $1", [f.id]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { demo_clients: n } });
  redirect(flash(`/secretary/firms/${f.id}`, n ? `Added ${n} demo clients to ${f.name}` : `${f.name} already has the demo clients`));
}

/** One firm, for the Secretary: its plan and subscription, NDPC licence and demo data, then its team and invitations. */
export default async function FirmTeam({ params, searchParams }: { params: Promise<{ firmId: string }>; searchParams: Promise<Record<string, string>> }) {
  await requireSecretary();
  const { firmId } = await params;
  const sp = await searchParams;
  const f = await one("select id, name, plan, tier, dpco_firm_id, subscription_ends::text as sub_ends, ndpc_dpco_status, ndpc_dpco_name, ndpc_checked_at, created_at from firms where id = $1", [/^[0-9a-f-]{36}$/.test(firmId) ? firmId : null]);
  if (!f) notFound();
  const dpcos = f.plan === "solo" ? await q("select id, name from firms where plan = 'firm' order by lower(name)") : [];
  const clients = (await one<{ n: number }>("select count(*)::int as n from clients where firm_id = $1 and archived_at is null", [f.id]))!.n;
  const members = await q(`select m.id, u.name, u.email, m.role, m.status, m.created_at, u.mfa_enabled
    from memberships m join users u on u.id = m.user_id where m.firm_id = $1
    order by (m.status = 'active') desc, case m.role when 'firm_admin' then 0 when 'lead_consultant' then 1 else 2 end, u.name`, [f.id]);
  const invites = await q(`select email, role, created_at, expires_at, expires_at <= now() as expired from invitations
    where firm_id = $1 and client_id is null and status = 'pending' order by created_at desc`, [f.id]);
  const active = members.filter((m) => m.status === "active").length;
  const tier = isTier(f.tier) ? f.tier : "starter";
  const plan = f.plan === "solo" ? PLAN_LABEL.solo : `${TIER_LABEL[tier]} plan (${seatText(tier).toLowerCase()})`;
  const ndpc = NDPC_LABEL[f.ndpc_dpco_status] ?? ["NDPC: not checked", "warn"], used = f.plan === "firm" ? await seatsUsed(f.id) : active;
  const limit = f.plan === "firm" ? TIER_SEATS[tier] : 1;
  return (
    <>
      <nav className="meta" aria-label="Breadcrumb"><Link href="/secretary/firms">Firms and plans</Link> / {f.name}</nav>
      <PageHead title={f.name} sub={`${plan}. ${active} active member${active === 1 ? "" : "s"}${f.plan === "firm" ? `, ${used} seat${used === 1 ? "" : "s"} in use counting pending invitations` : ""}; ${clients} client${clients === 1 ? "" : "s"}. Joined ${fmtWAT(f.created_at).split(",")[0]}.`} />
      <Flash sp={sp} />

      <div className="sec-panels">
        <form action={save} className="panel">
          <h2>Plan and subscription</h2>
          <Hidden values={{ firm_id: f.id }} />
          <Field label="Plan"><select name="plan" defaultValue={f.plan}>{Object.entries(PLAN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {f.plan === "firm" ? <>
            <Field label="DPCO plan" help={limit !== null && active > limit ? "Over its seat limit; existing members keep access." : "Existing members keep access; the seat limit applies to new invitations."}>
              <select name="tier" defaultValue={tier}>{TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]} ({TIER_SEATS[t] ?? "unlimited"} seats)</option>)}</select>
            </Field>
            <Field label="Subscription ends" help={!f.sub_ends ? "Not paid: the firm must pay before using its workspace." : f.sub_ends < todayWAT() ? `Ended on ${fmtDate(f.sub_ends)}.` : "For a payment made outside Paystack, or an extension. Leave empty if it must pay."}>
              <input type="date" name="ends" defaultValue={f.sub_ends ?? ""} />
            </Field>
          </> : <>
            <Field label="Works with (DPCO firm)" help={active > 1 ? `Has ${active} seats from before; existing members keep access. Its subscription follows its DPCO.` : "Its subscription follows its DPCO."}>
              <select name="dpco_firm_id" defaultValue={f.dpco_firm_id ?? ""}><option value="">Not chosen yet</option>{dpcos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            </Field>
          </>}
          <p className="meta">Changing the plan saves only the plan; then set the rest.</p>
          <Submit>Save changes</Submit>
        </form>

        {f.plan === "firm" && (
          <div className="sec-side">
            <section className="panel">
              <h2>NDPC licence</h2>
              <p><span className={`ndpc-flag ${ndpc[1]}`}>{ndpc[0]}</span></p>
              {f.ndpc_dpco_name && <p className="meta">Listed as {f.ndpc_dpco_name}.</p>}
              {f.ndpc_checked_at && <p className="meta">Checked {fmtWAT(f.ndpc_checked_at)}.</p>}
              <form action={checkNdpc}><Hidden values={{ firm_id: f.id }} /><Submit className="btn secondary">Check NDPC list</Submit></form>
            </section>
            <section className="panel">
              <h2>Demo data</h2>
              <p className="meta">Adds sample clients and records for a sales demo{f.sub_ends ? "" : ", and opens its subscription for 30 days"}.</p>
              <form action={demoData}><Hidden values={{ firm_id: f.id }} /><Submit className="btn secondary">Fill with demo data</Submit></form>
            </section>
          </div>
        )}
      </div>

      <h2>Team ({members.length})</h2>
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
