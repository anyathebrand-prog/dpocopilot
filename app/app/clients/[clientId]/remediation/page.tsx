import Link from "next/link";
import { redirect } from "next/navigation";
import { requireClient, clientBase, audit, notifyTeam } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { str, opt, flash } from "@/lib/form";
import { trackerStatus, todayWAT, fmtDate } from "@/lib/rules";
import { buildTracker, loadTracker, trackerSummary } from "@/lib/remediation";
import { storeFile, ACCEPT } from "@/lib/files";
import { Flash, Hidden, Empty, Banner, Field } from "@/components/ui";
import { Submit } from "@/components/client";

const validYear = (v: unknown) => { const y = Number(v); return Number.isInteger(y) && y >= 2019 && y <= 2100 ? y : null; };
const path = (base: string, year: number) => `${base}/remediation?year=${year}`;
const STATUS = [["not_started", "Not Started"], ["in_progress", "In Progress"], ["completed", "Completed"]];
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

async function build(fd: FormData) {
  "use server";
  const { user, client } = await requireClient(str(fd, "client_id"), { write: true, portal: true });
  const B = await clientBase(str(fd, "client_id"));
  const year = validYear(str(fd, "year"));
  if (!year) redirect(`${B}/remediation`);
  const added = await buildTracker(client.id, year, user.id);
  if (added === null) redirect(flash(path(B, year), `No Compliance Audit Returns checklist has been recorded for ${year}.`, "error"));
  await audit(user, "update", "remediation_tracker", client.id, { client_id: client.id, details: { audit_year: year, added } });
  redirect(flash(path(B, year), added ? `${added} action${added > 1 ? "s" : ""} added from the audit` : "Tracker is up to date with the audit"));
}

async function save(fd: FormData) {
  "use server";
  const a = await one("select * from remediation_actions where id = $1", [/^[0-9a-f-]{36}$/.test(str(fd, "id")) ? str(fd, "id") : null]);
  if (!a) redirect("/forbidden");
  const { user } = await requireClient(a.client_id, { write: true, portal: true });
  const B = await clientBase(a.client_id);
  const back = `${path(B, a.audit_year)}#a-${a.id}`;
  const status = STATUS.some(([s]) => s === str(fd, "status")) ? str(fd, "status") : a.status;
  const target = str(fd, "target_date"), closed = str(fd, "date_closed");
  if ((target && !isDate(target)) || (closed && !isDate(closed))) redirect(flash(back, "Enter dates with the date picker.", "error"));
  const dateClosed = closed || (status === "completed" ? todayWAT() : null);
  await q(`update remediation_actions set control_area = $2, owner = $3, target_date = $4, status = $5, evidence = $6, date_closed = $7, updated_by = $8, updated_at = now() where id = $1`,
    [a.id, str(fd, "control_area") || a.control_area, opt(fd, "owner"), target || null, status, opt(fd, "evidence"), dateClosed, user.id]);
  await audit(user, "update", "remediation_action", a.id, { client_id: a.client_id, details: { status } });
  // Documents chosen with Upload are filed against this action (kept, like all evidence).
  const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  let stored = 0;
  for (const f of files) {
    const r = await storeFile(user, { id: a.client_id, firm_id: a.firm_id }, f, null);
    if ("error" in r) redirect(flash(back, `Action saved${stored ? ` and ${stored} file${stored === 1 ? "" : "s"} uploaded` : ""}, but ${r.error}`, "error"));
    await q("update files set remediation_action_id = $2 where id = $1", [r.id, a.id]);
    stored++;
  }
  if (stored && user.kind === "contact") {
    const c = await one<{ name: string }>("select name from clients where id = $1", [a.client_id]);
    await notifyTeam(a.firm_id, a.client_id, "evidence_submitted", `${c!.name} uploaded ${stored === 1 ? "a document" : `${stored} documents`} for the remediation action: ${a.control_area}`, `/app/clients/${a.client_id}/remediation?year=${a.audit_year}#a-${a.id}`);
  }
  redirect(flash(back, stored ? `Action saved and ${stored} file${stored === 1 ? "" : "s"} uploaded` : "Action saved"));
}

/** Remediation tracker for one audit year: built from the audit, maintained here, exported in the tracker format. */
export default async function Remediation({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { clientId } = await params;
  const sp = await searchParams;
  const { client, user } = await requireClient(clientId, { portal: true });
  const B = await clientBase(clientId);
  const year = validYear(sp.year) ?? client.car_audit_year;
  const years = (await q<{ y: number }>("select distinct audit_year as y from client_car_items where client_id = $1 order by 1 desc", [clientId])).map((r) => r.y);
  const rows = await loadTracker(clientId, year);
  const today = todayWAT(), s = trackerSummary(rows, today);
  const ro = !!client.archived_at;
  const h = <Hidden values={{ client_id: clientId, year: String(year) }} />;
  const exp = (kind: string, format: string) => `/export?kind=${kind}&client=${clientId}&year=${year}&format=${format}`;
  const hasChecklist = years.includes(year);
  return (
    <>
      <div className="spread">
        <h2 style={{ marginTop: 0 }}>Remediation tracker · {year}</h2>
        {rows.length > 0 && (
          <div className="row">
            <a className="btn" href={exp("car-tracker", "xlsx")}>Download Excel tracker</a>
            <a className="btn secondary" href={exp("car-plan", "pdf")} target="_blank">PDF</a>
            <a className="btn secondary" href={exp("car-plan", "doc")}>Word</a>
            <a className="btn secondary" href={exp("car-plan", "pdf") + "&cover=only"} target="_blank">Cover letter (PDF)</a><a className="btn secondary" href={exp("car-plan", "doc") + "&cover=only"}>Cover letter (Word)</a>
          </div>
        )}
      </div>
      <Flash sp={sp} />
      <div className="row" style={{ gap: 6, margin: "8px 0 16px" }} aria-label="Audit years">
        {years.map((y) => <Link key={y} href={path(B, y)} className={`btn ${y === year ? "" : "quiet"}`} aria-current={y === year ? "page" : undefined}>{y}{y === client.car_audit_year ? " (active)" : ""}</Link>)}
      </div>
      {!hasChecklist ? (
        <Empty><p><b>No Compliance Audit Returns checklist has been recorded for {year}.</b></p><p>The tracker is built from that year&apos;s audit. <Link href={B.startsWith("/portal") ? "/portal/car" : `${B}/car-readiness?year=${year}`}>Open Compliance Audit Returns</Link></p></Empty>
      ) : (
        <>
          {!ro && (
            <form action={build} className="row" style={{ marginBottom: 16 }}>{h}
              <Submit className={rows.length ? "btn secondary" : "btn"}>{rows.length ? "Update from audit" : "Build tracker from the audit"}</Submit>
              <span className="meta">{rows.length ? "Adds actions for newly open items and findings. Your edits are kept." : "Creates one action per open checklist item and open finding."}</span>
            </form>
          )}
          {rows.length > 0 && user.kind === "firm" && user.plan === "firm" && ( // the DPCO's own report: not for Solo DPOs or the client portal
            <details className="group panel" style={{ marginBottom: 16 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>Generate Prior Year Audit Assessment Report</summary>
              <p className="meta">The status of the {year} audit&apos;s findings from this tracker: Completed actions are Closed, In Progress Partially Closed, Not Started Open. Evidence / comments and uploaded documents are shown as the evidence reviewed. Prepared by your firm&apos;s signatory.</p>
              <form method="get" action="/export" target="_blank" style={{ maxWidth: 560 }}>
                <Hidden values={{ kind: "prior-year-audit", client: clientId, year: String(year) }} />
                <div className="row">
                  <Field label="Assessment from" help="Defaults to the audit report date."><input type="date" name="start" /></Field>
                  <Field label="Assessment to" help="Defaults to today."><input type="date" name="end" /></Field>
                </div>
                <div className="row">
                  <button className="btn" name="format" value="pdf">Generate (PDF)</button>
                  <button className="btn secondary" name="format" value="doc">Generate (Word)</button>
                </div>
              </form>
            </details>
          )}
          {rows.length === 0 ? <Empty><p>No remediation actions yet.</p></Empty> : (
            <>
              <section className="panel" style={{ marginBottom: 24 }}>
                <div className="row" style={{ gap: 24 }}>
                  <div><div className="meta">Total findings</div><b className="num" style={{ fontSize: 26 }}>{s.total}</b></div>
                  <div><div className="meta">High</div><b className="num" style={{ fontSize: 26 }}>{s.high}</b></div>
                  <div><div className="meta">Medium</div><b className="num" style={{ fontSize: 26 }}>{s.medium}</b></div>
                  <div><div className="meta">Low</div><b className="num" style={{ fontSize: 26 }}>{s.low}</b></div>
                  <div><div className="meta">Completion rate</div><b className="num" style={{ fontSize: 26 }}>{s.completion}%</b></div>
                </div>
                <p style={{ margin: "12px 0 0" }}>{Object.entries(s.status).map(([k, n]) => `${k}: ${n}`).join(" · ")}</p>
                <p className="meta" style={{ margin: "6px 0 0" }}>{s.byPart.map(([p, n]) => `${p.replace(/^Part \d+: /, "")} ${n}`).join(" · ")}</p>
              </section>
              {s.status.Overdue > 0 && <Banner kind="warn">{s.status.Overdue} action{s.status.Overdue > 1 ? "s are" : " is"} past the target date.</Banner>}
              {rows.map((r, n) => {
                const st = trackerStatus(r, today);
                return (
                  <div key={r.id} id={`a-${r.id}`} className={`rule-row ${st === "Overdue" ? "urgent" : st === "Completed" ? "" : r.priority === "high" ? "soon" : "info"}`} style={{ display: "block" }}>
                    <div className="spread"><span><b>{n + 1}. {r.control_area}</b> <span className="meta">· {r.audit_part.replace(/^Part \d+: /, "")} · {r.priority === "high" ? "High" : r.priority === "medium" ? "Medium" : "Low"} priority</span></span>
                      <span className="meta"><b>{st}</b>{r.target_date && ` · target ${fmtDate(r.target_date)}`}{r.date_closed && ` · closed ${fmtDate(r.date_closed)}`}</span></div>
                    <p className="small" style={{ margin: "6px 0 0" }}><b>Non-conformity:</b> {r.non_conformity}</p>
                    <p className="small" style={{ margin: "4px 0 0" }}><b>Recommendation:</b> {r.recommendation}</p>
                    {!ro && (
                      <form action={save} className="row" style={{ marginTop: 8, alignItems: "flex-end" }}>
                        <Hidden values={{ id: r.id }} />
                        <label className="small" style={{ flex: "1 1 200px" }}>Control area <input name="control_area" defaultValue={r.control_area} /></label>
                        <label className="small" style={{ flex: "1 1 160px" }}>Suggested owner <input name="owner" defaultValue={r.owner ?? ""} /></label>
                        <label className="small">Target date <input type="date" name="target_date" defaultValue={r.target_date ?? ""} style={{ display: "block" }} /></label>
                        <label className="small">Status <select name="status" defaultValue={r.status} style={{ display: "block", width: "auto" }}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                        <label className="small" style={{ flex: "2 1 240px" }}>Evidence / comments <input name="evidence" defaultValue={r.evidence ?? ""} /></label>
                        <label className="small" style={{ flex: "1 1 220px" }} title="PDF, Word, Excel, CSV, text or photos. Up to 25 MB each.">Upload documents <input type="file" name="file" multiple accept={ACCEPT} style={{ display: "block" }} /></label>
                        <label className="small">Date closed <input type="date" name="date_closed" defaultValue={r.date_closed ?? ""} style={{ display: "block" }} /></label>
                        <Submit className="btn secondary">Save</Submit>
                      </form>
                    )}
                    {!!r.files?.length && (
                      <p className="small" style={{ margin: "8px 0 0" }}><b>Uploaded:</b> {r.files.map((f, i) => <span key={f.id}>{i > 0 && " · "}<a href={`/files/${f.id}`}>{f.name}</a></span>)}</p>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </>
  );
}
