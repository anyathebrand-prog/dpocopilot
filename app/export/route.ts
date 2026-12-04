import { getUser, clientScope, scopeArgs, audit } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { getVersion, signatureFor } from "@/lib/data";
import { dpiaText, LAWFUL_BASIS } from "@/lib/templates";
import { todayWAT, fmtWAT, riskLevel, readiness, CAR_CATEGORIES, carItemRisk, carRisk } from "@/lib/rules";
import { TODO } from "@/lib/templates";
import { loadCarReport, carReportHtml } from "@/lib/car-report";
import { buildTracker, loadTracker, trackerHtml, trackerXlsx } from "@/lib/remediation";
import { loadDpiaReport, dpiaReportHtml } from "@/lib/dpia-report";
import { htmlToDocx } from "@/lib/docx";
import { assessmentHtml } from "@/lib/assessments";
import { loadLiaReport, liaReportHtml } from "@/lib/lia-report";
import { invoiceHtml } from "@/lib/invoice";
import { ropaHtml } from "@/lib/ropa-report";
import { dpiaReadinessHtml } from "@/lib/dpia-readiness";
import { liaReadinessHtml } from "@/lib/lia-readiness";
import { loadCarReadinessDoc, carReadinessDocHtml } from "@/lib/car-readiness-doc";
import { loadTrend } from "@/lib/car-perf";
import { carPerfHtml, carPerfCsv } from "@/lib/car-perf-report";
import { KPIS } from "@/lib/car-perf-model";
import { tpraReportHtml, tpraRequestHtml } from "@/lib/tpra-report";
import { loadTpra, evidenceState, firmModel } from "@/lib/tpra";
import { asModel, score, FACTORS, DOMAINS } from "@/lib/tpra-model";
import { liaType } from "@/lib/lia-docs";
import { loadTia } from "@/lib/tia";
import { tiaReportHtml, tiaRequestHtml } from "@/lib/tia-report";
import { assess as tiaAssess, mechanismLabel, CATEGORIES } from "@/lib/tia-model";
import { docType } from "@/lib/dpia-docs";
import { loadFramework, frameworkHtml } from "@/lib/framework";
import { planHtml } from "@/lib/training";
import { projectPlanHtml } from "@/lib/project-plan";
import { proposalHtml, coverLetterHtml, customProposalHtml } from "@/lib/proposal";
import { reportCover } from "@/lib/cover-letter";
import { registerXlsx } from "@/lib/incidents";
import { incidentReportHtml } from "@/lib/incident-report";
import { loadSemiAnnual, semiAnnualHtml, halfOf } from "@/lib/semi-annual-report";
import { loadPriorYear, priorYearHtml } from "@/lib/prior-year-report";
import { GUIDES, guideHtml } from "@/lib/guide";
import { loadAuditNotice, auditNoticeHtml } from "@/lib/audit-notice";
import { loadReadinessLetter, readinessLetterHtml } from "@/lib/readiness-letter";
import { clientDepartments, workplanFor } from "@/lib/audit-workplan";
import { list } from "@/lib/questionnaire";
import { answersOf } from "@/lib/data";
import { COUNTRY } from "@/lib/country";

// F15 export. ponytail: PDF = print-ready HTML the browser saves as PDF; Word = HTML served as .doc, which Word opens.
// Swap for Playwright PDF + the `docx` package (TRD §1) when tagged PDFs or native .docx become a requirement.

const CSS = `body{font:17px/28px "Source Serif 4",Georgia,serif;color:#1b2433;max-width:760px;margin:40px auto;padding:0 24px}
h1{font-size:26px;line-height:34px}h2{font-size:20px;margin-top:28px}.todo{background:#fff3d6}
.seal{border:2px solid #2a3f9d;outline:2px solid #2a3f9d;outline-offset:2px;padding:10px 14px;margin:24px 4px;font:14px/20px Arial,sans-serif}
.meta{font:13px/18px Arial,sans-serif;color:#5f6878}table{border-collapse:collapse;width:100%;font:13px/18px Arial,sans-serif}
td,th{border:1px solid #c9ced6;padding:6px;text-align:left;vertical-align:top}.noprint{margin:16px 0}@media print{.noprint{display:none}}.break{break-before:page}.note{font:13px/18px Arial,sans-serif;color:#5f6878}`;

/** `letter` (?cover=only) replaces the report with its cover letter. */
async function page(title: string, inner: string, format: string, filename: string, css = CSS, letter = "") {
  if (letter) { inner = letter; title = `Cover letter - ${title}`; filename = `cover-letter-${filename}`; }
  if (format === "doc") {
    // Native Word: same content as the PDF, with its page header text and orientation.
    const header = css.match(/@top-center\s*\{\s*content:\s*"((?:[^"\\]|\\.)*)"/)?.[1]?.replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex, ch) => hex ? String.fromCodePoint(parseInt(hex, 16)) : ch);
    const docx = await htmlToDocx(inner, { title, header, landscape: /size:\s*A4 landscape/.test(css) });
    return new Response(new Uint8Array(docx), { headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="${filename}.docx"` } });
  }
  const html = `<!doctype html><html lang="${COUNTRY.locale}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>
    <div class="noprint"><button onclick="print()">Print or save as PDF</button></div>${inner}</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Same plain-text document format as components/ui Doc, rendered to an HTML string. */
function docHtml(body: string) {
  const out: string[] = [];
  let list: string[] = [];
  const mark = (s: string) => esc(s).split(esc(TODO)).join(`<span class="todo">${esc(TODO)}</span>`);
  const flush = () => { if (list.length) out.push(`<ul>${list.map((l) => `<li>${mark(l)}</li>`).join("")}</ul>`); list = []; };
  for (const line of body.split(/\n/)) {
    if (line.startsWith("- ")) { list.push(line.slice(2)); continue; }
    flush();
    if (line.startsWith("# ")) out.push(`<h1>${mark(line.slice(2))}</h1>`);
    else if (line.startsWith("## ")) out.push(`<h2>${mark(line.slice(3))}</h2>`);
    else if (line.trim()) out.push(`<p>${mark(line)}</p>`);
  }
  flush();
  return out.join("");
}
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();
const denied = () => new Response("Not found", { status: 404 });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind"), format = url.searchParams.get("format") === "doc" ? "doc" : "pdf";
  const u = await getUser();
  if (!u) return denied();
  // Each client report has a cover letter, downloaded on its own with ?cover=only (the "Cover letter" buttons).
  const cover = (clientId: string, k: Parameters<typeof reportCover>[1], title: string) => (url.searchParams.get("cover") === "only" ? reportCover(clientId, k, title) : Promise.resolve(""));

  // The client's own contacts open the exports of their self-service modules (DPIAs, LIAs, transfers, processors, remediation, training).
  const SELF_SERVICE = new Set(["lia-readiness", "dpia-readiness", "dpia-report", "assessment", "tpra-request", "tpra-register", "tia-request", "tia-register", "training-plan", "car-tracker", "car-plan", "semi-annual"]);
  const canSeeClient = async (clientId: string) =>
    u.kind === "firm" ? !!(await one(`select 1 from clients c where c.id = $3 and ${clientScope(u)}`, [...scopeArgs(u), clientId]))
      : u.kind === "contact" && u.client_id === clientId && SELF_SERVICE.has(kind ?? "");

  if (kind === "version") {
    const v = await getVersion(url.searchParams.get("id") ?? "");
    if (!v || !["approved", "awaiting_client_signoff", "client_signed_off"].includes(v.status)) return denied(); // FR11.4: approved only
    const contactOk = u.kind === "contact" && u.client_id === v.client_id && (v.parent_type === "dpia" || !!(await one("select 1 from signoff_requests where version_id = $1", [v.id])));
    if (!contactOk && !(await canSeeClient(v.client_id))) return denied();
    const client = await one("select name from clients where id = $1", [v.client_id]);
    let title = "Document", body = v.body;
    if (v.parent_type === "dpia") { const d = await one("select title from dpias where id = $1", [v.parent_id]); title = `DPIA: ${d!.title}`; body = dpiaText(d!.title, v.body, riskLevel); }
    else if (v.parent_type === "document") title = (await one("select title from documents where id = $1", [v.parent_id]))!.title;
    else if (v.parent_type === "dsar") title = "DSAR response";
    else title = "Breach notification";
    const sig = await signatureFor(v.id);
    const seal = `<div class="seal"><b>${sig ? "Signed by client" : "Approved"}</b><br>${esc(client!.name)} · Version ${v.version_no}, approved by ${esc(v.approved_by_name)}<br>${fmtWAT(v.approved_at!)}${sig ? `<br>Signed by ${esc(sig.typed_name)} (${esc(sig.contact_name)}) on ${fmtWAT(sig.signed_at)}. Code sent by ${sig.otp_channel}. Document fingerprint (SHA-256): ${sig.content_sha256}` : ""}</div>`;
    await audit(u, "export", v.parent_type, v.parent_id, { client_id: v.client_id, details: { version: v.version_no, format } });
    return page(title, seal + docHtml(body), format, slug(`${client!.name}-${title}-v${v.version_no}`), CSS, await cover(v.client_id, "version", title));
  }

  if (kind === "lia-readiness") {
    // LIA Readiness Document: s.25 NDPA and the documents the client must provide (with received/outstanding status for an LIA).
    const id = url.searchParams.get("id") ?? "", cid = url.searchParams.get("client") ?? "";
    const la = /^[0-9a-f-]{36}$/.test(id) ? await one("select a.*, r.purpose from assessments a left join ropa_entries r on r.id = a.ropa_entry_id where a.id = $1 and a.kind = 'lia'", [id]) : null;
    const clientId = la?.client_id ?? (/^[0-9a-f-]{36}$/.test(cid) ? cid : null);
    if (!clientId || !(await canSeeClient(clientId))) return denied();
    const ans = await answersOf(clientId), c = (await one("select name from clients where id = $1", [clientId]))!;
    let received: Map<string, string[]> | undefined;
    if (la) {
      received = new Map();
      for (const f of await q<{ name: string; text: string }>("select original_name as name, coalesce(text_content, '') as text from files where assessment_id = $1 order by created_at", [la.id])) {
        const t = liaType(f); if (t) received.set(t, [...(received.get(t) ?? []), f.name]);
      }
    }
    const r = liaReadinessHtml({ org: String(ans.org_legal_name || c.name), received, lia: la ? { title: la.title, activity: la.purpose, year: la.assessment_year } : undefined });
    await audit(u, "export", "lia_readiness", la?.id ?? clientId, { client_id: clientId, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }

  if (kind === "car-performance-template") { // import template: every KPI code with its name, for the user to fill in
    const y = new Date().getFullYear() - 2;
    const rows = [["car_year", "kpi_code", "kpi_name", "numerator", "denominator", "raw_value", "notes"],
      ...KPIS.map((k) => [y, k.code, k.name, "", "", "", k.kind === "percent" ? "Counts (numerator of denominator), or the percentage in raw_value" : k.kind === "count" ? "Number in raw_value" : "On time, Late or Not filed"])];
    const csv = rows.map((r) => r.map((x) => (/[",]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x))).join(",")).join("\r\n");
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="car-performance-import-template.csv"` } });
  }
  if (kind === "car-performance") {
    // CAR Performance Trend: PDF/Word report or CSV. Firm users see every year; the client's own contacts see locked years only.
    const cid = url.searchParams.get("client") ?? "";
    const portal = u.kind === "contact";
    if (!/^[0-9a-f-]{36}$/.test(cid) || !(portal ? u.client_id === cid : await canSeeClient(cid))) return denied();
    const t = await loadTrend(cid, { lockedOnly: portal, endYear: Number(url.searchParams.get("end")) || undefined });
    const c = (await one("select name from clients where id = $1", [cid]))!;
    const org = String((await answersOf(cid)).org_legal_name || c.name);
    await audit(u, "export", "car_performance", cid, { client_id: cid, details: { format: url.searchParams.get("format") } });
    if (url.searchParams.get("format") === "csv") return new Response(carPerfCsv(t, portal), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${slug(`${org}-car-performance`)}.csv"` } });
    const r = carPerfHtml({ org, by: u.name, t, portal });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "car-readiness-doc") {
    // Compliance Audit Returns Document: the documents the client must make available for the annual audit, by group.
    const cid = url.searchParams.get("client") ?? "", year = Number(url.searchParams.get("year"));
    if (!/^[0-9a-f-]{36}$/.test(cid) || !Number.isInteger(year) || year < 2019 || year > 2100 || !(await canSeeClient(cid))) return denied();
    const r = carReadinessDocHtml(await loadCarReadinessDoc(cid, year));
    await audit(u, "export", "car_readiness_doc", cid, { client_id: cid, details: { format, year } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }

  if (kind === "dpia-readiness") {
    // DPIA Readiness Document: s.28(4) NDPA and the documents the client must provide (with received/outstanding status for a DPIA).
    const id = url.searchParams.get("id") ?? "", cid = url.searchParams.get("client") ?? "";
    const dp = /^[0-9a-f-]{36}$/.test(id) ? await one("select * from dpias where id = $1", [id]) : null;
    const clientId = dp?.client_id ?? (/^[0-9a-f-]{36}$/.test(cid) ? cid : null);
    if (!clientId || !(await canSeeClient(clientId))) return denied();
    const ans = await answersOf(clientId), c = (await one("select name from clients where id = $1", [clientId]))!;
    let received: Map<string, string[]> | undefined, department: string | null = null;
    if (dp) {
      received = new Map();
      for (const f of await q<{ name: string; text: string }>("select original_name as name, coalesce(text_content, '') as text from files where dpia_id = $1 order by created_at", [dp.id])) {
        const t = docType(f); if (t) received.set(t, [...(received.get(t) ?? []), f.name]);
      }
      department = (await one<{ d: string }>("select string_agg(distinct r.department, ', ') as d from dpia_ropa dr join ropa_entries r on r.id = dr.ropa_entry_id where dr.dpia_id = $1", [dp.id]))?.d ?? null;
    }
    // Without a DPIA, the title, department and system typed on the DPIAs page make it a document for that one system.
    const typed = (k: string) => (url.searchParams.get(k) ?? "").trim().slice(0, 200) || null;
    const forSystem = !dp && (typed("title") || typed("system") || typed("department")) ? { title: typed("title") ?? "", system: typed("system"), department: typed("department") } : undefined;
    const r = dpiaReadinessHtml({ org: String(ans.org_legal_name || c.name), received, dpia: dp ? { title: dp.title, system: dp.system_name, department, year: dp.assessment_year } : forSystem });
    await audit(u, "export", "dpia_readiness", dp?.id ?? clientId, { client_id: clientId, details: { format, ...(forSystem ?? {}) } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }

  if (kind === "dpia-report") {
    // DPIA report in the DPCO format, from the DPIA's current version (drafts included, marked as such). Firm users only.
    const id = url.searchParams.get("id") ?? "";
    const dp = /^[0-9a-f-]{36}$/.test(id) ? await one("select client_id from dpias where id = $1", [id]) : null;
    if (!dp || !(await canSeeClient(dp.client_id))) return denied();
    const r = dpiaReportHtml((await loadDpiaReport(id))!);
    await audit(u, "export", "dpia_report", id, { client_id: dp.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css, await cover(dp.client_id, "dpia-report", "Data Protection Impact Assessment Report"));
  }

  if (kind === "guide") { // How DPO Copilot works: the workspace guide (firm users) or the portal guide (everyone signed in)
    const who = url.searchParams.get("who") === "firm" ? "firm" : "client";
    if (who === "firm" && u.kind === "contact") return denied();
    const r = guideHtml(GUIDES[who]);
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "incident-register") { // the client's own register, as Excel; contacts only (it's their internal log)
    if (u.kind !== "contact") return denied();
    const rows = await q<{ number: string; data: Record<string, string> }>("select number, data from incidents where client_id = $1 order by number", [u.client_id]);
    const ans = await answersOf(u.client_id!), c = (await one("select name from clients where id = $1", [u.client_id]))!;
    const org = String(ans.org_legal_name || c.name);
    await audit(u, "export", "incident_register", u.client_id!, { client_id: u.client_id, details: { format: "xlsx" } });
    return new Response(new Uint8Array(await registerXlsx(org, String(ans.dpo_name ?? ""), rows)), { headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${slug(`${org} Data Privacy Incident Register`)}.xlsx"` } });
  }
  if (kind === "incident-report") { // one incident from the client's register, as PDF or Word; contacts only, their own client
    if (u.kind !== "contact") return denied();
    const id = url.searchParams.get("id") ?? "";
    const r = /^[0-9a-f-]{36}$/.test(id) ? await one<{ id: string; number: string; data: Record<string, string> }>("select id, number, data from incidents where id = $1 and client_id = $2", [id, u.client_id]) : null;
    if (!r) return denied();
    const ans = await answersOf(u.client_id!), c = (await one("select name from clients where id = $1", [u.client_id]))!;
    const doc = incidentReportHtml({ org: String(ans.org_legal_name || c.name), dpo: String(ans.dpo_name ?? ""), number: r.number, data: r.data });
    await audit(u, "export", "incident_report", r.id, { client_id: u.client_id, details: { format, number: r.number } });
    return page(doc.title, doc.body, format, slug(doc.title), doc.css);
  }
  if (kind === "audit-notice") { // letter + attached invoice; contacts may open their own once sent
    const id = url.searchParams.get("id") ?? "";
    const d = /^[0-9a-f-]{36}$/.test(id) ? await loadAuditNotice(id) : null;
    const contactOk = !!d && u.kind === "contact" && u.client_id === d.n.client_id && !!d.n.sent_at;
    if (!d || !(contactOk || (u.kind === "firm" && (await canSeeClient(d.n.client_id))))) return denied();
    const r = auditNoticeHtml(d);
    await audit(u, "export", "audit_notice", id, { client_id: d.n.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "readiness") { // Data Protection Audit Readiness Letter
    const id = url.searchParams.get("id") ?? "";
    const d = /^[0-9a-f-]{36}$/.test(id) ? await loadReadinessLetter(id) : null;
    if (!d || !(await canSeeClient(d.l.client_id))) return denied();
    const r = readinessLetterHtml(d);
    await audit(u, "export", "readiness_letter", id, { client_id: d.l.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "library") { // published regulatory documents, readable by every firm user
    const id = url.searchParams.get("id") ?? "";
    const d = u.kind === "firm" && /^[0-9a-f-]{36}$/.test(id) ? await one("select * from reg_documents where id = $1 and status = 'published'", [id]) : null;
    if (!d) return denied();
    const secs = await q("select section_ref, heading, body from reg_sections where document_id = $1 order by position", [id]);
    await audit(u, "export", "reg_document", id, { details: { format } });
    return page(d.title, `<h1>${esc(d.title)}</h1><p class="meta">${esc(d.version_label)} · from the DPO Copilot regulatory library · guidance, not legal advice; check the official gazetted text</p>` +
      secs.map((s) => `<h2>${esc(s.section_ref)}${s.heading ? ` ${esc(s.heading)}` : ""}</h2>${String(s.body).split(/\n\s*\n|\n/).filter((x) => x.trim()).map((x) => `<p>${esc(x)}</p>`).join("")}`).join(""),
      format, slug(`${d.title}-${d.version_label}`));
  }
  if (kind === "invoice" || kind === "receipt") {
    const id = url.searchParams.get("id") ?? "";
    const inv = /^[0-9a-f-]{36}$/.test(id) ? await one("select * from invoices where id = $1", [id]) : null;
    const contactOk = !!inv && u.kind === "contact" && u.client_id === inv.client_id && inv.status !== "cancelled";
    if (!inv || !(contactOk || (u.kind === "firm" && (await canSeeClient(inv.client_id))))) return denied();
    let pay: { receipt_no: string; paid_on: string; percent: number; paidPct: number } | undefined;
    if (kind === "receipt") { // one instalment's receipt (?pay=), or the latest one
      const pid = url.searchParams.get("pay") ?? "";
      const p = await one("select * from invoice_payments where invoice_id = $1" + (/^[0-9a-f-]{36}$/.test(pid) ? " and id = $2" : " order by created_at desc limit 1"), /^[0-9a-f-]{36}$/.test(pid) ? [inv.id, pid] : [inv.id]);
      if (p) pay = { receipt_no: p.receipt_no, paid_on: p.paid_on, percent: Number(p.percent), paidPct: Number((await one("select coalesce(sum(percent),0) as s from invoice_payments where invoice_id = $1 and created_at <= $2", [inv.id, p.created_at]))!.s) };
      else if (inv.status !== "paid" || !inv.receipt_no) return denied();
    }
    const firm = (await one("select * from doc_firms where id = $1", [inv.firm_id]))!;
    const ans = Object.fromEntries((await q("select question_key, answer from answers where client_id = $1 and question_key in ('org_legal_name','org_address','org_email','org_phone')", [inv.client_id])).map((r) => [r.question_key, r.answer]));
    const c = (await one("select name from clients where id = $1", [inv.client_id]))!;
    const r = invoiceHtml(inv, firm, { name: String(ans.org_legal_name || c.name), address: ans.org_address, email: ans.org_email, phone: ans.org_phone }, kind === "receipt", pay);
    await audit(u, "export", kind, id, { client_id: inv.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "proposal") { // prospect, not a client yet: firm-scoped
    const id = url.searchParams.get("id") ?? "";
    // Own firm's proposals; a Solo DPO's only once approved by their DPCO, whose reviewers may read them while reviewing.
    const p = u.kind === "firm" && /^[0-9a-f-]{36}$/.test(id) ? await one(`select p.* from proposals p join firms f on f.id = p.firm_id where p.id = $1
      and ((p.firm_id = $2 and (f.plan <> 'solo' or (p.review_status = 'approved' and $3 <> 'doc'))) or (f.dpco_firm_id = $2 and f.dpco_status = 'approved' and p.review_status is not null))`, [id, u.firm_id, format]) : null; // a Solo DPO gets the approved PDF only
    if (!p) return denied();
    const firm = (await one("select * from doc_firms where id = $1", [p.firm_id]))!;
    const created = p.created_at instanceof Date ? p.created_at.toISOString() : String(p.created_at);
    const doc = url.searchParams.get("doc") === "letter" ? coverLetterHtml : p.template === "custom" && p.custom_text ? customProposalHtml : proposalHtml; // own template: its rewritten text
    const r = doc({ ...p, created_at: created } as any, firm);
    await audit(u, "export", "proposal", id, { details: { format, doc: url.searchParams.get("doc") ?? "proposal" } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "tpra-request" || (kind === "assessment" && /^[0-9a-f-]{36}$/.test(url.searchParams.get("id") ?? "") && (await one("select 1 from assessments where id = $1 and kind = 'tpra'", [url.searchParams.get("id")])))) {
    // Third-party risk: the Processor Risk Assessment report, or the evidence request. Contacts may open their own client's.
    const d = await loadTpra(url.searchParams.get("id") ?? "");
    if (!d || !((u.kind === "contact" && u.client_id === d.a.client_id) || (await canSeeClient(d.a.client_id)))) return denied();
    const c = (await one("select name, firm_id from clients where id = $1", [d.a.client_id]))!;
    const ans = await answersOf(d.a.client_id);
    const org = String(ans.org_legal_name || c.name);
    const model = d.a.model ? asModel(d.a.model) : await firmModel(c.firm_id);
    const ev = evidenceState({ answers: d.a.answers, model }, d.rows, d.files, todayWAT());
    const r = kind === "tpra-request"
      ? tpraRequestHtml({ org, by: u.name, answers: d.a.answers, model, ev, year: d.a.assessment_year })
      : tpraReportHtml({ org, by: u.name, a: { ...d.a, model } as any, ev, tasks: d.tasks, ropa: d.ropa.map((x) => x.purpose) });
    await audit(u, "export", kind === "tpra-request" ? "tpra_request" : "assessment_tpra", d.a.id, { client_id: d.a.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css, kind === "tpra-request" ? "" : await cover(d.a.client_id, "tpra", "Data Processor Third Party Risk Assessment"));
  }
  const tiaId = url.searchParams.get("id") ?? "";
  if ((kind === "tia-request" && /^[0-9a-f-]{36}$/.test(tiaId)) || (kind === "assessment" && /^[0-9a-f-]{36}$/.test(tiaId) && (await one("select 1 from assessments where id = $1 and kind = 'tia'", [tiaId])))) {
    // Transfer risk: the assessment report, or the Transfer Readiness Document for one transfer. Contacts may open their own client's.
    const d = await loadTia(tiaId);
    if (!d || !((u.kind === "contact" && u.client_id === d.a.client_id) || (await canSeeClient(d.a.client_id)))) return denied();
    const c = (await one("select name from clients where id = $1", [d.a.client_id]))!;
    const org = String((await answersOf(d.a.client_id)).org_legal_name || c.name);
    const r = kind === "tia-request" ? tiaRequestHtml({ org, by: u.name, answers: d.a.answers, docs: d.docs })
      : tiaReportHtml({ org, by: u.name, a: d.a as any, docs: d.docs, tasks: d.tasks, ropa: d.ropa.map((x) => x.purpose) });
    await audit(u, "export", kind === "tia-request" ? "tia_request" : "assessment_tia", d.a.id, { client_id: d.a.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css, kind === "tia-request" ? "" : await cover(d.a.client_id, "tia", "Cross-Border Data Transfer Risk Assessment"));
  }
  if (kind === "assessment") {
    const id = url.searchParams.get("id") ?? "";
    const a = /^[0-9a-f-]{36}$/.test(id) ? await one("select a.*, u.name as approver from assessments a left join users u on u.id = a.approved_by where a.id = $1", [id]) : null;
    if (!a || !(await canSeeClient(a.client_id))) return denied();
    const c = (await one("select c.name, f.name as firm from clients c join firms f on f.id = c.firm_id where c.id = $1", [a.client_id]))!;
    const ans = await one("select answer from answers where client_id = $1 and question_key = 'org_legal_name'", [a.client_id]);
    const ropa = a.ropa_entry_id ? await one("select * from ropa_entries where id = $1", [a.ropa_entry_id]) : null;
    if (a.kind === "lia") { // LIA report in the DPCO's LIA report format
      const lr = liaReportHtml((await loadLiaReport(id))!);
      await audit(u, "export", "assessment_lia", id, { client_id: a.client_id, details: { format } });
      return page(lr.title, lr.body, format, slug(lr.title), lr.css, await cover(a.client_id, "lia", "Legitimate Interest Assessment Report"));
    }
    const r = assessmentHtml(a as any, { org: String(ans?.answer || c.name), firm: c.firm, ropa: ropa as any });
    await audit(u, "export", `assessment_${a.kind}`, id, { client_id: a.client_id, details: { format } });
    return page(r.title, r.body, format, slug(r.title), CSS, await cover(a.client_id, a.kind, a.kind === "tia" ? "Cross-Border Transfer Risk Assessment" : "Data Processor Third Party Risk Assessment"));
  }

  const clientId = url.searchParams.get("client") ?? "";
  const ownRopa = kind === "ropa" && u.kind === "contact" && u.client_id === clientId; // the client downloads its own RoPA from the portal
  if (!/^[0-9a-f-]{36}$/.test(clientId) || !(ownRopa || (await canSeeClient(clientId)))) return denied();
  const client = await one("select name, car_audit_year from clients where id = $1", [clientId]);
  const stamp = `<p class="meta">${esc(client!.name)} · exported ${fmtWAT(new Date())} by ${esc(u.name)}</p>`;

  if (kind === "prior-year-audit") { // Prior Year Audit Assessment Report: DPCO firms only (not Solo DPOs, not client contacts)
    if (u.kind !== "firm" || u.plan !== "firm") return denied();
    const year = Number(url.searchParams.get("year"));
    if (!Number.isInteger(year) || year < 2019 || year > 2100) return denied();
    const d = await loadPriorYear(clientId, year, { start: url.searchParams.get("start"), end: url.searchParams.get("end") }, u.name);
    if (!d.rows.length) return new Response("No remediation tracker for that year. Build it from the audit first.", { status: 404 });
    const r = priorYearHtml(d);
    await audit(u, "export", "prior_year_audit_report", clientId, { client_id: clientId, details: { format, year } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "semi-annual") { // DPO Semi-Annual Report for one half-year, filled from the client's records
    const p = halfOf(url.searchParams.get("period"));
    const r = semiAnnualHtml(await loadSemiAnnual(clientId, p, { submittedTo: (url.searchParams.get("to") ?? "").slice(0, 120) }));
    await audit(u, "export", "semi_annual_report", clientId, { client_id: clientId, details: { format, period: p.key } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "tia-request") { // Transfer Readiness Document for all of the client's transfers
    const ans = await answersOf(clientId);
    const r = tiaRequestHtml({ org: String(ans.org_legal_name || client!.name), by: u.name, countries: list(ans.transfer_countries) });
    await audit(u, "export", "tia_request", clientId, { client_id: clientId, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css);
  }
  if (kind === "tia-register") { // Cross-Border Data Transfer Register as Excel
    const rows = await q("select a.*, to_char(a.next_review, 'YYYY-MM-DD') as nr from assessments a where a.client_id = $1 and a.kind = 'tia' order by a.answers->>'destination', a.answers->>'recipient'", [clientId]);
    await audit(u, "export", "tia_register", clientId, { client_id: clientId, details: { format: "xlsx" } });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Transfer register", { views: [{ state: "frozen", ySplit: 4 }] });
    ws.addRow([client!.name]).font = { bold: true, size: 16, color: { argb: "FF0D1F4A" } };
    ws.addRow(["Cross-Border Data Transfer Register"]).font = { bold: true, size: 13 };
    ws.addRow([`Exported ${fmtWAT(new Date())} by ${u.name}`]).font = { italic: true, size: 9 };
    const cols = ["Recipient", "Role", "Destination", "Data categories", "Sensitive", "Data subjects", "Purpose", "Systems", "Sub-processors", "Mechanism", "Adequacy decision", "Consent obtained",
      ...CATEGORIES.map((c) => `${c.label} (inherent / residual)`), "Inherent", "Residual", "Recommended action", "Next review", "Status"];
    const hr = ws.addRow(cols);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D1F4A" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
    for (const a of rows) {
      const A = a.answers, r = tiaAssess(A);
      ws.addRow([A.recipient || a.title, A.recipient_role, A.destination, A.data, A.sensitive, A.subjects_count, A.purpose, A.systems, A.subprocessors, mechanismLabel(A.mechanism), A.adequacy_decision, A.consent_obtained,
        ...CATEGORIES.map((_, i) => [r.inherent[i], r.residual[i]].map((x) => x ?? "–").join(" / ")), r.rating ?? "", r.residualRating ?? "", r.action ?? "", a.nr ?? "",
        a.client_signed_at ? "Approved by management" : a.status === "approved" ? "Approved" : "Draft"].map((x) => x ?? "")).alignment = { wrapText: true, vertical: "top" };
    }
    cols.forEach((_, i) => { ws.getColumn(i + 1).width = i < 12 ? 22 : 16; });
    return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${slug(`${client!.name}-transfer-register`)}.xlsx"` } });
  }
  if (kind === "tpra-register") { // processor register as Excel
    const rows = await q("select a.*, to_char(a.next_review, 'YYYY-MM-DD') as nr, a.client_signed_at from assessments a where a.client_id = $1 and a.kind = 'tpra' order by a.answers->>'vendor'", [clientId]);
    await audit(u, "export", "tpra_register", clientId, { client_id: clientId, details: { format: "xlsx" } });
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Processor register", { views: [{ state: "frozen", ySplit: 4 }] });
    ws.addRow([client!.name]).font = { bold: true, size: 16, color: { argb: "FF0D1F4A" } };
    ws.addRow(["Processor register (Third-Party Risk Assessments)"]).font = { bold: true, size: 13 };
    ws.addRow([`Exported ${fmtWAT(new Date())} by ${u.name}`]).font = { italic: true, size: 9 };
    const cols = ["Processor", "Service", "Hosting", "Data leaves Nigeria", "Sub-processors", "DCPMI", ...FACTORS.map((f) => f.label), "Impact", ...DOMAINS.map((d) => d.label), "Control %", "Likelihood", "Residual", "Rating", "Decision", "DPA", "Next review", "Status"];
    const hr = ws.addRow(cols);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D1F4A" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
    for (const a of rows) {
      const A = a.answers, r = score(A, asModel(a.model));
      ws.addRow([A.vendor || a.title, A.service, A.location, A.leaves_nigeria, A.subprocessors, A.dcpmi, ...r.factors.map((x) => x ?? ""), r.impact ?? "", ...r.domains.map((x) => x ?? ""), r.controlPct ?? "", r.likelihood ?? "", r.residual ?? "",
        a.rating ?? r.rating ?? "", r.decision ?? "", A.dpa_status || "Not started", a.nr ?? "", a.client_signed_at ? "Client signed" : a.status === "approved" ? "Approved" : "Draft"].map((x) => x ?? "")).alignment = { wrapText: true, vertical: "top" };
    }
    cols.forEach((_, i) => { ws.getColumn(i + 1).width = i < 6 ? 24 : 12; });
    return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${slug(`${client!.name}-processor-register`)}.xlsx"` } });
  }

  if (kind === "project-plan") {
    const rows = await q(`select t.*, us.name as assignee from tasks t left join memberships m on m.id = t.assignee_membership_id left join users us on us.id = m.user_id
      where t.client_id = $1 order by coalesce(t.start_on, t.due_on) nulls last, t.created_at`, [clientId]);
    const org = (await one("select answer from answers where client_id = $1 and question_key = 'org_legal_name'", [clientId]))?.answer || client!.name;
    const firm = (await one("select f.* from firms f join clients c on c.firm_id = f.id where c.id = $1", [clientId]))!;
    const r = projectPlanHtml(String(org), firm, rows);
    await audit(u, "export", "project_plan", clientId, { client_id: clientId, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css, await cover(clientId, "project-plan", "Project Plan"));
  }
  if (kind === "training-plan") {
    const year = /^\d{4}$/.test(url.searchParams.get("year") ?? "") ? url.searchParams.get("year")! : String(client!.car_audit_year ?? new Date().getFullYear());
    const rows = await q("select * from trainings where client_id = $1 and extract(year from starts_on) = $2 order by starts_on, created_at", [clientId, Number(year)]);
    const files = await q<{ training_id: string; evidence_kind: string | null }>("select training_id, evidence_kind from files where training_id = any($1::uuid[])", [rows.map((r) => r.id)]);
    const ev: Record<string, { evidence_kind: string | null }[]> = {};
    for (const f of files) (ev[f.training_id] ??= []).push(f);
    const org = (await one("select answer from answers where client_id = $1 and question_key = 'org_legal_name'", [clientId]))?.answer || client!.name;
    const firm = (await one("select f.name from firms f join clients c on c.firm_id = f.id where c.id = $1", [clientId]))!.name;
    const r = planHtml(String(org), firm, year, rows, ev);
    await audit(u, "export", "training_plan", clientId, { client_id: clientId, details: { format, year } });
    return page(r.title, r.body, format, slug(r.title), r.css, await cover(clientId, "training-plan", `Capacity Building Plan ${year}`));
  }
  if (kind === "workplan") { // CAR audit work plan for one department (Section B)
    const ans = await answersOf(clientId), dept = url.searchParams.get("dept") ?? "";
    if (!clientDepartments((ans.org_structure_file as { text?: string } | undefined)?.text, list(ans.org_departments)).includes(dept)) return denied();
    const p = workplanFor(dept, await q("select purpose, data_categories, system_owner from ropa_entries where client_id = $1 and state = 'active' and lower(department) = lower($2)", [clientId, dept]) as any);
    const org = String(ans.org_legal_name || client!.name), title = `${org} CAR Audit Work Plan - ${dept}`;
    const asked = Number(url.searchParams.get("year")), wpYear = Number.isInteger(asked) && asked >= 2019 && asked <= 2100 ? asked : client!.car_audit_year;
    const obs = Object.fromEntries((await q<{ ref: string; observation: string }>("select ref, observation from workplan_observations where client_id = $1 and audit_year = $2 and dept = $3", [clientId, wpYear, dept])).map((o) => [o.ref, o.observation]));
    await audit(u, "export", "audit_workplan", clientId, { client_id: clientId, details: { format, dept } });
    return page(title, `<h1>CAR Audit Work Plan — ${esc(dept)}</h1><p class="meta">${esc(org)} · NDPA 2023 / GAID 2025 Article 10 Compliance Audit Returns${p.unit ? ` · based on the work plan for ${esc(p.unit.name)}` : ""}</p>
      <table>${[["Data subjects", p.profile.subjects], ["Key personal data", p.profile.data], ["Key systems / records", p.profile.systems], ["Key processes", p.profile.keyProcesses], ["Inherent data risk", p.profile.risk]].filter(([, v]) => v).map(([k, v]) => `<tr><td class="k">${k}</td><td>${esc(v)}</td></tr>`).join("")}</table>
      <table><tr><th>Ref</th><th>CAR area</th><th>GAID / NDPA reference</th><th>Control objective</th><th>Audit procedure</th><th>Evidence to obtain</th><th>Risk</th><th>Observation</th><th>Status</th><th>Rating</th></tr>
      ${p.rows.map((c) => `<tr><td>${esc(c.ref)}</td><td>${c.specific ? `<b>${esc(c.area)}</b>` : esc(c.area)}</td><td>${esc(c.law)}</td><td>${esc(c.objective)}</td><td>${esc(c.procedure)}</td><td>${esc(c.evidence)}</td><td>${esc(c.risk)}</td><td>${esc(obs[c.ref] ?? "")}</td><td></td><td></td></tr>`).join("")}</table>
      <p class="meta">Bold CAR areas are controls specific to this department. Ratings: Compliant, Partially Compliant, Non-Compliant, Not Applicable.</p>`,
      format, slug(title), CSS + "@page{size:A4 landscape}td,th{font-size:11px}");
  }
  if (kind === "framework") { // Data Protection Framework in the DPCO's framework format
    const r = frameworkHtml(await loadFramework(clientId));
    await audit(u, "export", "data_protection_framework", clientId, { client_id: clientId, details: { format } });
    return page(r.title, r.body, format, slug(r.title), r.css, await cover(clientId, "framework", "Data Protection Framework"));
  }
  if (kind === "ropa") {
    const dept = (url.searchParams.get("dept") ?? "").trim().slice(0, 120);
    const rows = await q("select * from ropa_entries where client_id = $1 and state = 'active'" + (dept ? " and lower(department) = lower($2)" : "") + " order by department nulls last, purpose", dept ? [clientId, dept] : [clientId]);
    const cols: [string, (r: any) => string][] = [["Purpose", (r) => r.purpose], ["Department", (r) => r.department], ["Lawful basis", (r) => (r.lawful_basis ? LAWFUL_BASIS[r.lawful_basis] : "")], ["Data subjects", (r) => r.data_subjects], ["Data categories", (r) => r.data_categories],
      ["Recipients", (r) => r.recipients], ["Transfers outside Nigeria", (r) => (r.has_transfer ? `Yes. ${r.transfer_safeguard ?? "No safeguard recorded"}` : "No")], ["Retention", (r) => r.retention_period], ["Security measures", (r) => r.security_measures], ["System / owner", (r) => r.system_owner]];
    const TITLE = `Record of Processing Activities (RoPA)${dept ? ` — ${dept}` : ""}`;
    if (url.searchParams.get("format") === "xlsx") {
      await audit(u, "export", "ropa", clientId, { client_id: clientId, details: { format: "xlsx", dept: dept || undefined } });
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("RoPA", { views: [{ state: "frozen", ySplit: 4 }] });
      ws.addRow([client!.name]).font = { bold: true, size: 16, color: { argb: "FF0D1F4A" } };
      ws.addRow([TITLE]).font = { bold: true, size: 13 };
      ws.addRow([`Exported ${fmtWAT(new Date())} by ${u.name}`]).font = { italic: true, size: 9 };
      const hr = ws.addRow(cols.map(([h]) => h));
      hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D1F4A" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
      for (const r of rows) ws.addRow(cols.map(([, f]) => f(r) ?? "")).alignment = { wrapText: true, vertical: "top" };
      ws.addRow([]); ws.addRow([]);
      ws.addRow(["Prepared by:", "______________________________", "", "Approved by:", "______________________________"]);
      ws.addRow([]);
      ws.addRow(["Date:", "______________________", "", "Date:", "______________________"]);
      cols.forEach((_, i) => { ws.getColumn(i + 1).width = 26; });
      return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${slug(`${client!.name}-ropa${dept ? `-${dept}` : ""}`)}.xlsx"` } });
    }
    await audit(u, "export", "ropa", clientId, { client_id: clientId, details: { format, dept: dept || undefined } });
    const rep = ropaHtml(rows, { client: client!.name, dept: dept || undefined, by: u.name });
    return page(rep.title, rep.body, format, slug(`${client!.name}-ropa${dept ? `-${dept}` : ""}`), rep.css, await cover(clientId, "ropa", "Record of Processing Activities"));
  }

  if (kind === "car-report" || kind === "car-plan" || kind === "car-tracker") {
    const asked = Number(url.searchParams.get("year"));
    const year: number = Number.isInteger(asked) && asked >= 2019 && asked <= 2100 ? asked : client!.car_audit_year;
    const d = await loadCarReport(clientId, year);
    if (!d) return new Response(`No Compliance Audit Returns checklist has been recorded for ${year}.`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    if (kind === "car-report") {
      const r = carReportHtml(d);
      await audit(u, "export", "car_report", clientId, { client_id: clientId, details: { format, audit_year: year } });
      return page(r.title, r.body, format, slug(r.title), r.css, await cover(clientId, "car-report", `Data Protection Compliance Audit Report ${year}`));
    }
    // Remediation tracker: built from the audit the first time, then whatever the team has maintained in the app.
    let rows = await loadTracker(clientId, year);
    if (!rows.length) { await buildTracker(clientId, year, u.id); rows = await loadTracker(clientId, year); }
    const o = { org: d.org, year, firm: d.client.firm_name };
    await audit(u, "export", "remediation_tracker", clientId, { client_id: clientId, details: { format: kind === "car-tracker" ? "xlsx" : format, audit_year: year } });
    if (kind === "car-tracker") {
      return new Response(new Uint8Array(await trackerXlsx(rows, o)), { headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${slug(`${d.org} NDPA Remediation Tracker ${year}`)}.xlsx"` } });
    }
    const r = trackerHtml(rows, o);
    return page(r.title, r.body, format, slug(r.title), r.css, await cover(clientId, "car-plan", `NDPA Remediation Plan ${year}`));
  }

  if (kind === "car") {
    const asked = Number(url.searchParams.get("year"));
    const auditYear: number = Number.isInteger(asked) && asked >= 2019 && asked <= 2100 ? asked : client!.car_audit_year;
    const items = await q("select * from client_car_items where client_id = $1 and audit_year = $2 and category_key <> 'data_processors' order by category_key, position", [clientId, auditYear]);
    const findings = await q("select * from car_findings where client_id = $1 and audit_year = $2 order by status, created_at", [clientId, auditYear]);
    if (!items.length) return new Response(`No Compliance Audit Returns checklist has been recorded for ${auditYear}.`, { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
    const r = readiness(items as { category_key: string; status: string }[]);
    const label: Record<string, string> = { complete: "Complete", in_progress: "In progress", missing: "Missing", not_applicable: "Not applicable" };
    const riskLabel = (x: string | null | undefined) => (x ? x[0].toUpperCase() + x.slice(1) : "—");
    const risk = carRisk(items as { category_key: string; status: string }[]);
    const year = ` · ${auditYear} audit`;
    await audit(u, "export", "car_checklist", clientId, { client_id: clientId, details: { format, audit_year: auditYear } });
    return page("Compliance Audit Returns checklist", `<h1>Compliance Audit Returns checklist${year}</h1>${stamp}<p>Overall readiness: <b>${r.overall.pct}%</b> (${r.overall.complete} of ${r.overall.applicable} applicable items complete)</p>` +
      (risk ? `<p>Risk score: <b>${risk.score} / 100 (${riskLabel(risk.rating)})</b>. Item risk follows status and question priority: Missing high, In progress medium, Complete low; a Medium-priority question drops one level.</p>` : "") +
      Object.entries(CAR_CATEGORIES).filter(([k]) => items.some((i) => i.category_key === k)).map(([k, l]) => {
        const cat = items.filter((i) => i.category_key === k); const cr = carRisk(cat as { category_key: string; status: string; priority: string | null }[]);
        const row = (i: any, n: number) => (i.section && i.section !== cat[n - 1]?.section ? `<tr><th colspan="8">${esc(i.section)}</th></tr>` : "") +
          `<tr><td>${esc(i.item_text)}</td><td>${riskLabel(i.priority)}</td><td>${esc(i.answer ?? "")}</td><td>${esc(i.evidence_notes ?? "")}</td><td>${label[i.status]}</td><td>${esc(i.na_reason ?? "")}</td><td>${riskLabel(carItemRisk(i.status, i.priority))}</td><td>${esc(i.recommendation ?? "")}</td></tr>`;
        return `<h2>${l} (${r.byCategory[k].pct}%${cr ? `, ${riskLabel(cr.rating)} risk` : ""})</h2><table><tr><th>Audit parameter</th><th>Priority</th><th>Answer / facts</th><th>Evidence / documents</th><th>Status</th><th>Non-conformity / observation</th><th>Risk</th><th>Recommendation</th></tr>${cat.map(row).join("")}</table>`;
      }).join("") +
      `<h2>Other findings and observations</h2>` + (findings.length
        ? `<table><tr><th>Finding / observation</th><th>Risk</th><th>Status</th><th>Recommendation</th></tr>${findings.map((f) => `<tr><td>${esc(f.observation)}</td><td>${riskLabel(f.risk)}</td><td>${f.status === "resolved" ? "Resolved" : "Open"}</td><td>${esc(f.recommendation ?? "")}</td></tr>`).join("")}</table>`
        : `<p>None recorded.</p>`),
      format, slug(`${client!.name}-compliance-audit-returns-${auditYear}`), CSS, await cover(clientId, "car", `Compliance Audit Returns Checklist ${auditYear}`));
  }
  return denied();
}
