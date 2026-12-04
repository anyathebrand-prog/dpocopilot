import Link from "next/link";
import { redirect } from "next/navigation";
import { TIERS, TIER_LABEL, TIER_SEATS, isTier, type Tier } from "@/lib/firm-tiers";
import { requireSecretary, audit, PLAN_LABEL, type Plan } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { str, flash } from "@/lib/form";
import { fmtWAT } from "@/lib/rules";
import { Flash, Hidden, PageHead } from "@/components/ui";
import { Submit } from "@/components/client";
import { fillDemo } from "@/lib/demo";
import { licensedDpcos } from "@/lib/ndpc";
import { matchDpco } from "@/lib/ndpc-match";

const NDPC_LABEL: Record<string, [string, string]> = {
  active: ["NDPC: licensed (Active)", "ok"], expired: ["NDPC: licence Expired", "warn"],
  unverified: ["NDPC: not yet verified", "warn"], not_listed: ["NDPC: not on the DPCO list", "bad"],
};

/** Check a DPCO firm against NDPC's list of licensed DPCOs again (after an expired licence is renewed, or NDPC was down at sign-up). */
async function checkNdpc(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await one("select id, name from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  if (!f) redirect("/secretary/firms");
  let r: ReturnType<typeof matchDpco>;
  try { r = matchDpco(await licensedDpcos(), f.name); }
  catch { redirect(flash("/secretary/firms", `NDPC's site couldn't be reached, so ${f.name} wasn't checked. Try again later.`, "error")); }
  const status = !r.match ? "not_listed" : /^active$/i.test(r.match.status) ? "active" : "expired";
  await q("update firms set ndpc_dpco_status = $2, ndpc_dpco_name = $3, ndpc_checked_at = now() where id = $1", [f.id, status, r.match?.name ?? null]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { ndpc_dpco_status: status } });
  redirect(flash("/secretary/firms", r.match ? `${f.name} is on NDPC's DPCO list as ${r.match.name} (${r.match.status}).`
    : `${f.name} isn't on NDPC's DPCO list.${r.close.length ? ` Closest listed: ${r.close.join("; ")}.` : ""}`, r.match && status === "active" ? undefined : "error"));
}

async function setPlan(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const plan = str(fd, "plan") as Plan;
  const f = await one("select id, name, plan from firms where id = $1", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  if (!f || !PLAN_LABEL[plan]) redirect("/secretary/firms");
  await q("update firms set plan = $2 where id = $1", [f.id, plan]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { plan, was: f.plan } });
  redirect(flash("/secretary/firms", `${f.name} is now on the ${PLAN_LABEL[plan]} plan`));
}

/** A DPCO firm's plan (Starter, Growth, Firm), set by hand. Existing members keep access; the seat limit applies to new invitations. */
async function setTier(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const tier = str(fd, "tier");
  const f = await one("select id, name, tier from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  if (!f || !isTier(tier)) redirect("/secretary/firms");
  await q("update firms set tier = $2 where id = $1", [f.id, tier]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { tier, was: f.tier } });
  redirect(flash("/secretary/firms", `${f.name} is now on the ${TIER_LABEL[tier]} plan`));
}

/** A Solo DPO's DPCO firm (chosen at first sign-in); the Secretary can change or clear it. */
async function setDpco(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await one("select id, name from firms where id = $1 and plan = 'solo'", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  const d = str(fd, "dpco_firm_id") ? await one("select id, name from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(str(fd, "dpco_firm_id")) ? str(fd, "dpco_firm_id") : null]) : null;
  if (!f || (str(fd, "dpco_firm_id") && !d)) redirect("/secretary/firms");
  await q("update firms set dpco_firm_id = $2, dpco_status = $3 where id = $1", [f.id, d?.id ?? null, d ? "approved" : null]); // set by the Secretary: approved
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { dpco_firm_id: d?.id ?? null } });
  redirect(flash("/secretary/firms", d ? `${f.name} now works with ${d.name}` : `${f.name} will choose its DPCO at next sign-in`));
}

/** Set a DPCO's subscription end date by hand (a payment made outside Paystack, or an extension). Empty = not paid. */
async function setSubEnd(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await one("select id, name from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  const end = str(fd, "ends");
  if (!f || (end && !/^\d{4}-\d{2}-\d{2}$/.test(end))) redirect("/secretary/firms");
  await q("update firms set subscription_ends = $2 where id = $1", [f.id, end || null]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { subscription_ends: end || null } });
  redirect(flash("/secretary/firms", end ? `${f.name}'s subscription now ends on ${end}` : `${f.name} must pay before using its workspace`));
}

/** Load sample clients and records into a DPCO for a sales demo; opens its subscription for 30 days if it has none. */
async function demoData(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const f = await one("select id, name, subscription_ends from firms where id = $1 and plan = 'firm'", [/^[0-9a-f-]{36}$/.test(str(fd, "firm_id")) ? str(fd, "firm_id") : null]);
  if (!f) redirect("/secretary/firms");
  const n = await fillDemo(f.id);
  if (!f.subscription_ends) await q("update firms set subscription_ends = ((now() + interval '1 hour')::date + 30) where id = $1", [f.id]);
  await audit(u, "update", "firm", f.id, { firm_id: f.id, details: { demo_clients: n } });
  redirect(flash("/secretary/firms", n ? `Added ${n} demo clients to ${f.name}` : `${f.name} already has the demo clients`));
}

/** Every firm on the platform and its plan. Solo DPO: one seat, no spreadsheet import. DPCO Firm: everything. */
export default async function Firms({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireSecretary();
  const sp = await searchParams;
  const firms = await q(`select f.id, f.name, f.plan, f.tier, f.created_at, f.dpco_firm_id, f.subscription_ends::text as sub_ends, f.ndpc_dpco_status, f.ndpc_dpco_name, f.ndpc_checked_at,
      (select count(*)::int from memberships m where m.firm_id = f.id and m.status = 'active') as seats,
      (select count(*)::int from clients c where c.firm_id = f.id and c.archived_at is null) as clients
    from firms f order by f.name`);
  return (
    <>
      <PageHead title="Firms and plans" sub="Solo DPO: one seat, no team invitations or spreadsheet import. DPCO firms: Starter up to 3 seats, Growth up to 10, Firm unlimited." />
      <Flash sp={sp} />
      <div className="cx-hscroll">
      <table className="register sec-firms">
        <thead><tr><th>Firm</th><th className="num">Team</th><th className="num">Clients</th><th>Joined</th><th>Plan</th><th>Solo DPO works with</th><th>Subscription ends</th></tr></thead>
        <tbody>{firms.map((f) => (
          <tr key={f.id}>
            <td><Link href={`/secretary/firms/${f.id}`}>{f.name}</Link>
              {f.plan === "firm" && <div className="small" style={{ fontWeight: 400, marginTop: 4 }}>
                <span className={`ndpc-flag ${NDPC_LABEL[f.ndpc_dpco_status]?.[1] ?? "warn"}`}>{NDPC_LABEL[f.ndpc_dpco_status]?.[0] ?? "NDPC: not checked"}</span>
                {f.ndpc_dpco_name && <div className="meta">Listed as {f.ndpc_dpco_name}</div>}
                {f.ndpc_dpco_status !== "active" && <form action={checkNdpc} style={{ marginTop: 6 }}><Hidden values={{ firm_id: f.id }} /><Submit className="btn quiet">Check NDPC list</Submit></form>}
              </div>}</td>
            <td data-label="Team" className="num" style={{ whiteSpace: "nowrap" }}>{f.seats} active<div><Link href={`/secretary/firms/${f.id}`} className="small" aria-label={`View ${f.name}'s team`}>View team</Link></div></td>
            <td data-label="Clients" className="num">{f.clients}</td>
            <td data-label="Joined" className="small">{fmtWAT(f.created_at)}</td>
            <td data-label="Plan">
              <form action={setPlan} className="row">
                <Hidden values={{ firm_id: f.id }} />
                <select name="plan" defaultValue={f.plan} aria-label={`Plan for ${f.name}`} style={{ width: "auto", maxWidth: 220 }}>{Object.entries(PLAN_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <Submit className="btn secondary">Save</Submit>
              </form>
              {f.plan === "solo" && f.seats > 1 && <div className="meta">Has {f.seats} seats from before; existing members keep access.</div>}
              {f.plan === "firm" && (
                <form action={setTier} className="row" style={{ marginTop: 6 }}>
                  <Hidden values={{ firm_id: f.id }} />
                  <select name="tier" defaultValue={f.tier ?? "starter"} aria-label={`DPCO plan for ${f.name}`} style={{ width: "auto", maxWidth: 220 }}>{TIERS.map((t) => <option key={t} value={t}>{TIER_LABEL[t]} ({TIER_SEATS[t] ?? "unlimited"} seats)</option>)}</select>
                  <Submit className="btn secondary">Save</Submit>
                </form>)}
              {f.plan === "firm" && TIER_SEATS[(f.tier ?? "starter") as Tier] !== null && f.seats > TIER_SEATS[(f.tier ?? "starter") as Tier]! && <div className="meta">Over its seat limit; existing members keep access.</div>}
            </td>
            <td data-label="Works with">{f.plan !== "solo" ? <span className="meta">—</span> : (
              <form action={setDpco} className="row">
                <Hidden values={{ firm_id: f.id }} />
                <select name="dpco_firm_id" defaultValue={f.dpco_firm_id ?? ""} aria-label={`DPCO firm for ${f.name}`} style={{ width: "auto", maxWidth: 220 }}>
                  <option value="">Not chosen yet</option>
                  {firms.filter((d) => d.plan === "firm").map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <Submit className="btn secondary">Save</Submit>
              </form>)}</td>
            <td data-label="Subscription ends">{f.plan === "solo" ? <span className="meta">Follows its DPCO</span> : (
              <form action={setSubEnd} className="row">
                <Hidden values={{ firm_id: f.id }} />
                <input type="date" name="ends" defaultValue={f.sub_ends ?? ""} aria-label={`Subscription end for ${f.name}`} style={{ width: "auto", maxWidth: 220 }} />
                <Submit className="btn secondary">Save</Submit>
              </form>)}
              {f.plan === "firm" && <form action={demoData} style={{ marginTop: 6 }}><Hidden values={{ firm_id: f.id }} /><Submit className="btn secondary">Fill with demo data</Submit></form>}</td>
          </tr>
        ))}</tbody>
      </table>
      </div>
    </>
  );
}
