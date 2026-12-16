import Link from "next/link";
import { TIER_LABEL, TIER_SEATS, isTier } from "@/lib/firm-tiers";
import { requireSecretary } from "@/lib/auth";
import { q } from "@/lib/db";
import { fmtDate, fmtWAT, todayWAT } from "@/lib/rules";
import { Flash, PageHead } from "@/components/ui";
import { NDPC_LABEL } from "@/lib/ndpc-match";


/** Every firm on the platform at a glance. Changes (plan, subscription, Solo DPO's DPCO, NDPC check, demo data) are made on each firm's page. */
export default async function Firms({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireSecretary();
  const sp = await searchParams;
  const show = ["firm", "solo", "company", "archived"].includes(sp.show) ? sp.show : "all", term = (sp.q ?? "").trim().toLowerCase();
  const rows = await q(`select f.id, f.name, f.plan, f.tier, f.created_at, f.archived_at, f.subscription_ends::text as sub_ends, f.ndpc_dpco_status, d.name as dpco,
      (select count(*)::int from memberships m where m.firm_id = f.id and m.status = 'active')
        + (select count(*)::int from client_contacts cc where cc.firm_id = f.id and cc.status = 'active' and f.plan = 'company') as seats,
      (select c.subscription_ends::text from clients c where c.firm_id = f.id and f.plan = 'company' limit 1) as company_ends,
      (select coalesce(d2.name, r.invite_name) from dpco_requests r left join firms d2 on d2.id = r.dpco_firm_id where r.company_firm_id = f.id and r.status = 'pending' limit 1) as asked,
      (select count(*)::int from clients c where c.firm_id = f.id and c.archived_at is null) as clients
    from firms f left join firms d on d.id = f.dpco_firm_id where f.deleted_at is null order by lower(f.name)`);
  const all = rows.filter((f) => !f.archived_at), archived = rows.filter((f) => f.archived_at);
  const firms = (show === "archived" ? archived : all).filter((f) => (show === "all" || show === "archived" || f.plan === show) && (!term || f.name.toLowerCase().includes(term) || (f.dpco ?? "").toLowerCase().includes(term)));
  const today = todayWAT(), n = (p: string) => all.filter((f) => f.plan === p).length;
  const tab = (k: string, label: string) => {
    const qs = new URLSearchParams({ ...(k !== "all" ? { show: k } : {}), ...(term ? { q: sp.q! } : {}) }).toString();
    return <Link href={`/secretary/firms${qs ? `?${qs}` : ""}`} className={`sec-tab${show === k ? " on" : ""}`} aria-current={show === k ? "page" : undefined}>{label}</Link>;
  };
  return (
    <>
      <PageHead title="Firms and plans" sub="Solo DPO: one seat, no team invitations or spreadsheet import. Company: signed up on its own for the client portal and pays its own fee until it adds its DPCO. DPCO firms: Starter up to 3 seats, Growth up to 10, Firm unlimited. Select Manage to change a firm's plan or subscription, or to archive or delete it." />
      <Flash sp={sp} />
      <div className="sec-bar">
        <nav className="sec-tabs" aria-label="Show">{tab("all", `All (${all.length})`)}{tab("firm", `DPCO firms (${n("firm")})`)}{tab("solo", `Solo DPOs (${n("solo")})`)}{n("company") > 0 && tab("company", `Companies (${n("company")})`)}{archived.length > 0 && tab("archived", `Archived (${archived.length})`)}</nav>
        <form className="sec-search" role="search">
          {show !== "all" && <input type="hidden" name="show" value={show} />}
          <input type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Search firms" aria-label="Search firms" />
        </form>
      </div>
      {!firms.length ? <p className="meta">No firms match.</p> : (
      <div className="cx-hscroll">
      <table className="register sec-firms">
        <thead><tr><th>Firm</th><th>Plan</th><th>NDPC</th><th className="num">Team</th><th className="num">Clients</th><th>Subscription</th><th>Joined</th><th><span className="sr-only">Manage</span></th></tr></thead>
        <tbody>{firms.map((f) => {
          const tier = isTier(f.tier) ? f.tier : "starter", ndpc = NDPC_LABEL[f.ndpc_dpco_status] ?? ["NDPC: not checked", "warn"];
          return (
          <tr key={f.id}>
            <td><Link href={`/secretary/firms/${f.id}`}>{f.name}</Link>{f.archived_at && <div className="meta">Archived {fmtWAT(f.archived_at).split(",")[0]}</div>}</td>
            <td data-label="Plan">{f.plan === "company" ? <>Company<div className="meta">{f.asked ? `No DPCO yet; asked ${f.asked}` : "No DPCO yet"}</div></> : f.plan === "solo" ? <>Solo DPO<div className="meta">{f.dpco ? `With ${f.dpco}` : "DPCO not chosen yet"}</div></>
              : <>DPCO Firm<div className="meta">{TIER_LABEL[tier]}, {TIER_SEATS[tier] ? `up to ${TIER_SEATS[tier]} seats` : "unlimited seats"}</div></>}</td>
            <td data-label="NDPC">{f.plan === "firm" ? <span className={`ndpc-flag ${ndpc[1]}`}>{ndpc[0].replace("NDPC: ", "")}</span> : <span className="meta">—</span>}</td>
            <td data-label="Team" className="num">{f.seats}</td>
            <td data-label="Clients" className="num">{f.clients}</td>
            <td data-label="Subscription" className="small">{f.plan === "company" ? (f.company_ends ? <>Ends {fmtDate(f.company_ends)}</> : <span className="ndpc-flag warn">Not paid</span>)
              : f.plan === "solo" ? <span className="meta">Follows its DPCO</span>
              : !f.sub_ends ? <span className="ndpc-flag warn">Not paid</span>
              : f.sub_ends < today ? <span className="ndpc-flag bad">Ended {fmtDate(f.sub_ends)}</span> : <>Ends {fmtDate(f.sub_ends)}</>}</td>
            <td data-label="Joined" className="small" style={{ whiteSpace: "nowrap" }}>{fmtWAT(f.created_at).split(",")[0]}</td>
            <td><Link className="sec-manage" href={`/secretary/firms/${f.id}`} aria-label={`Manage ${f.name}`}>Manage</Link></td>
          </tr>);
        })}</tbody>
      </table>
      </div>)}
    </>
  );
}
