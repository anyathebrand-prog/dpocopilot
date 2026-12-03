import Link from "next/link";
import { ndpcBlock } from "@/lib/ndpc-guard";
import { requireFirm, canApprove } from "@/lib/auth";
import { units } from "@/lib/proposal";
import { q } from "@/lib/db";
import { naira } from "@/lib/invoice";
import { money } from "@/lib/proposal";
import { fmtDate } from "@/lib/rules";
import { PageHead, Flash, Empty, Field, Banner, Hidden } from "@/components/ui";
import { ProposalForm, type Template } from "./form";
import { deleteTemplate } from "./actions";
import { Submit } from "@/components/client";

/** Proposals to prospective clients: NDPA/GAID compliance proposal and contract, with cover letter. */
export default async function Proposals({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireFirm();
  const sp = await searchParams;
  const rows = await q(`select p.*, (select c.id from clients c where c.firm_id = p.firm_id and lower(c.name) = lower(p.client_name) and c.archived_at is null limit 1) as client_id
    from proposals p where p.firm_id = $1 order by p.created_at desc`, [u.firm_id]);
  const templates = await q<Template & { created_at: string }>("select id, name, file_name, created_at::text from proposal_templates where firm_id = $1 order by name", [u.firm_id]);
  const canAdd = u.plan !== "solo" && canApprove(u); // Firm Admins and Lead Consultants add clients; Solo DPOs get them on acceptance
  // Verify the client against last year's NDPC audit filings before the proposal form opens.
  const check = (sp.check ?? "").trim().slice(0, 200), year = new Date().getFullYear() - 1;
  const blocked = check ? await ndpcBlock(u.firm_id, check) : null;
  const verified = !!check && !blocked;
  return (
    <>
      <PageHead title="Proposals" sub="Data protection compliance proposals and service agreements for prospective clients, with a cover letter." />
      <Flash sp={sp} />
      {rows.length === 0 ? <Empty><p>No proposals yet.</p></Empty> : (
        <div className="tbl-wrap"><table className="register">
          <thead><tr><th>Proposal</th><th>Client</th><th>Date</th><th className="num">Total</th><th>Status</th>{canAdd && <th>Action</th>}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={`/app/proposals/${r.id}`}>{r.number}</Link></td>
              <td data-label="Client"><span style={{ display: "inline-block", width: 10, height: 10, background: r.primary_color, marginRight: 6 }} aria-hidden />{r.client_name}</td>
              <td data-label="Date" className="small">{fmtDate(String(r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at).slice(0, 10))}</td>
              <td data-label="Total" className="num">{naira(money(r as any).total)}</td>
              <td data-label="Status" className="small">{r.status}</td>
              {canAdd && <td data-label="Action">{r.client_id ? <Link href={`/app/clients/${r.client_id}`}>Open client</Link> : (
                <Link className="btn secondary" href={`/app/clients/new?${new URLSearchParams({ name: r.client_name, sector: r.sector ?? "", subjects: String(r.subjects_count ?? ""), departments: String(units(r.departments).length || ""), contact_name: r.contact_name ?? "", contact_email: r.email ?? "", website: r.client_website ?? "" })}`}>Add client</Link>)}</td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <details className="group" open={!!sp.new || rows.length === 0} style={{ marginTop: 24 }}>
        <summary>New proposal</summary>
        <form className="panel row" style={{ maxWidth: 720, alignItems: "flex-end", marginBottom: 12 }}>
            <input type="hidden" name="new" value="1" />
            <Field label="Name of the client" help={`Checked against the NDPC's ${year} audit filings before you continue.`} required>
              <input name="check" defaultValue={check} required minLength={3} style={{ width: 380 }} />
            </Field>
            <button className="btn">Verify</button>
        </form>
        {blocked && <Banner kind="error">{blocked}</Banner>}
        {check && !blocked && <Banner kind="ok"><b>{check}</b> is not on the NDPC&apos;s {year} audit list. You can go ahead with the proposal.</Banner>}
        {verified && <ProposalForm name={check} templates={templates} />}
      </details>
      {templates.length > 0 && (
        <section className="panel" style={{ marginTop: 24, maxWidth: 920 }}>
          <h3 style={{ marginTop: 0 }}>Your proposal templates</h3>
          <p className="meta" style={{ marginTop: 0 }}>Uploaded with a proposal. Pick one under Template on any proposal and we rewrite it for that client.</p>
          {templates.map((t) => (
            <form key={t.id} action={deleteTemplate} className="row" style={{ alignItems: "center", marginTop: 8 }}>
              <Hidden values={{ id: t.id }} />
              <span style={{ flex: "1 1 260px" }}><b>{t.name}</b> <span className="meta">{t.file_name} · added {fmtDate(t.created_at.slice(0, 10))}</span></span>
              <Submit className="btn quiet">Remove</Submit>
            </form>
          ))}
        </section>
      )}
    </>
  );
}
