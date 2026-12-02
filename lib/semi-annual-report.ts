// DPO Semi-Annual Report (NDPA 2023 / GAID 2025), in the format of the DPO_Semi_Annual_Report_GAID.docx template: cover, document control,
// seventeen sections and the evidence annex. Filled from the client's records for one half-year (the same records the dashboards show):
// compliance score, CAR checklist, RoPA, DPIAs, data subject requests, breaches and the incident register, transfers, processors,
// training, documents, gaps, findings and the remediation plan. Whatever DPO Copilot doesn't hold is left highlighted for the DPO to complete.
import { q, one } from "./db";
import { answersOf } from "./data";
import { list } from "./questionnaire";
import { fmtDate, todayWAT, riskLevel } from "./rules";
import { complianceScore } from "./compliance-score";
import { CSS as BASE } from "./car-report";
import { LAWFUL_BASIS } from "./templates";
import { TRAININGS } from "./training";
import { mechanismLabel } from "./tia-model";
import { computed as incidentStatus } from "./incidents";
import { reference } from "./breach";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** A blank the DPO completes, highlighted as in the template's square brackets. */
const todo = (s = "") => `<span style="background:#FFF3D6">[${s ? esc(s) : "&nbsp;&nbsp;"}]</span>`;
const cut = (s: unknown, n = 180) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const plural = (n: number, w: string, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const pctText = (p: number | null) => (p === null ? "–" : `${p}%`);

// ---------- Reporting periods ----------

export type Half = { key: string; year: number; half: 1 | 2; start: string; end: string; label: string };
export function half(year: number, h: 1 | 2): Half {
  const start = `${year}-${h === 1 ? "01-01" : "07-01"}`, end = `${year}-${h === 1 ? "06-30" : "12-31"}`;
  return { key: `${year}-H${h}`, year, half: h, start, end, label: `${fmtDate(start)} – ${fmtDate(end)}` };
}
/** The half-year a key names ("2026-H1"), or the one today falls in. */
export function halfOf(key: string | null | undefined, today = todayWAT()): Half {
  const m = /^(\d{4})-H([12])$/.exec(key ?? "");
  if (m && Number(m[1]) >= 2019 && Number(m[1]) <= 2100) return half(Number(m[1]), Number(m[2]) as 1 | 2);
  return half(Number(today.slice(0, 4)), Number(today.slice(5, 7)) <= 6 ? 1 : 2);
}
export const previousHalf = (p: Half) => (p.half === 2 ? half(p.year, 1) : half(p.year - 1, 2));
/** The current half-year and the ones before it, newest first (for the period picker). */
export function recentHalves(n = 4, today = todayWAT()) {
  const out = [halfOf(null, today)];
  while (out.length < n) out.push(previousHalf(out[out.length - 1]));
  return out;
}

// ---------- Loading ----------

const DONE = new Set(["approved", "awaiting_client_signoff", "client_signed_off"]);
const STATUS: Record<string, string> = { draft: "Draft", in_review: "In review", approved: "Approved", awaiting_client_signoff: "Approved, awaiting client sign-off", client_signed_off: "Approved and signed off" };
const REGULATORS: Record<string, string> = {
  "Financial services": "Central Bank of Nigeria (CBN) and Securities and Exchange Commission (SEC) regulations",
  Health: "National Health Act 2014 and National Health Insurance Authority (NHIA) requirements",
  Education: "National Universities Commission (NUC) and Federal Ministry of Education requirements",
  Telecoms: "Nigerian Communications Commission (NCC) regulations, including the Consumer Code of Practice",
  "Government or public sector": "Freedom of Information Act 2011 and applicable public service rules",
  "Retail or e-commerce": "Federal Competition and Consumer Protection Act 2018",
  Technology: "Cybercrimes (Prohibition, Prevention, etc.) Act 2015 (as amended) and NITDA guidelines",
};

export async function loadSemiAnnual(clientId: string, p: Half, opts: { submittedTo?: string } = {}) {
  const today = todayWAT(), prev = previousHalf(p);
  const c = (await one(`select c.name, c.sector, c.mi_class, c.car_audit_year, c.car_filing_due_on::text as car_due, f.name as firm_name, f.plan, d.name as dpco_name
    from clients c join firms f on f.id = c.firm_id left join firms d on d.id = f.dpco_firm_id where c.id = $1`, [clientId]))!;
  const a = await answersOf(clientId);
  const str = (k: string) => (typeof a[k] === "string" && (a[k] as string).trim() ? (a[k] as string).trim() : null);
  const org = str("org_legal_name") ?? c.name;
  const { score, parts } = await complianceScore(clientId);

  const car = await q<{ category_key: string; item_text: string; status: string; answer: string | null }>(`select category_key, item_text, status, answer from client_car_items
    where client_id = $1 and audit_year = $2 and category_key <> 'data_processors' order by position`, [clientId, c.car_audit_year ?? 0]);
  const ropa = await q<{ id: string; purpose: string; department: string | null; lawful_basis: string | null; data_categories: string | null; involves_sensitive: boolean; has_transfer: boolean;
    retention_period: string | null; security_measures: string | null; is_high_risk: boolean; state: string; created_on: string; has_dpia: boolean }>(`select r.id, r.purpose, r.department, r.lawful_basis,
      r.data_categories, r.involves_sensitive, r.has_transfer, r.retention_period, r.security_measures, r.is_high_risk, r.state, r.created_at::date::text as created_on,
      exists (select 1 from dpia_ropa dr where dr.ropa_entry_id = r.id) as has_dpia
    from ropa_entries r where r.client_id = $1 and r.state in ('active','proposed') order by r.department nulls last, r.purpose`, [clientId]);
  const dpias = await q<{ title: string; system_name: string | null; status: string; body: string; approved_on: string | null; created_on: string; department: string | null }>(`select d.title, d.system_name,
      coalesce(v.status, 'draft') as status, coalesce(v.body, '') as body, to_char(v.approved_at at time zone 'Africa/Lagos', 'YYYY-MM-DD') as approved_on, d.created_at::date::text as created_on,
      (select string_agg(distinct r.department, ', ') from dpia_ropa dr join ropa_entries r on r.id = dr.ropa_entry_id where dr.dpia_id = d.id) as department
    from dpias d left join lateral (select status, body, approved_at from content_versions where parent_type = 'dpia' and parent_id = d.id order by version_no desc limit 1) v on true
    where d.client_id = $1 order by d.created_at`, [clientId]);
  const docs = await q<{ template_key: string | null; title: string; status: string }>(`select d.template_key, d.title, coalesce(v.status, 'draft') as status from documents d
    left join lateral (select status from content_versions where parent_type = 'document' and parent_id = d.id order by version_no desc limit 1) v on true where d.client_id = $1 order by d.title`, [clientId]);
  const assessments = await q<{ kind: string; title: string; status: string; answers: Record<string, string>; rating: string | null; approved_on: string | null }>(`select kind, title, status, answers, rating,
      to_char(approved_at at time zone 'Africa/Lagos', 'YYYY-MM-DD') as approved_on from assessments where client_id = $1 order by title`, [clientId]);
  const gaps = await q<{ message: string; severity: string; next_action: string }>(`select message, severity, next_action from gap_findings where client_id = $1 and state = 'open'
    order by case severity when 'high' then 0 when 'medium' then 1 else 2 end`, [clientId]);
  const findings = await q<{ observation: string; risk: string; recommendation: string | null }>("select observation, risk, recommendation from car_findings where client_id = $1 and audit_year = $2 and status = 'open' order by created_at", [clientId, c.car_audit_year ?? 0]);
  const remediation = await q<{ recommendation: string; non_conformity: string; owner: string | null; target_date: string | null; status: string; priority: string; date_closed: string | null }>(`select recommendation,
      non_conformity, owner, target_date::text, status, priority, date_closed::text from remediation_actions where client_id = $1 and audit_year = $2
    order by case priority when 'high' then 0 when 'medium' then 1 else 2 end, target_date nulls last, position`, [clientId, c.car_audit_year ?? 0]);
  const evidenceNames = (await q<{ n: string }>(`select original_name as n from files where client_id = $1 union all select title from evidence_requests where client_id = $1 and status = 'accepted'`, [clientId])).map((r) => r.n);

  /** What happened in one half-year: requests, breaches, incidents and training. */
  const activity = async (h: Half) => {
    const dsars = await q<{ request_type: string; status: string; received_on: string; deadline_on: string; closed_on: string | null }>(`select request_type, status, received_on::text,
        deadline_on::text, to_char(closed_at at time zone 'Africa/Lagos', 'YYYY-MM-DD') as closed_on from dsars where client_id = $1 and received_on between $2 and $3`, [clientId, h.start, h.end]);
    const breaches = await q<{ id: string; aware_on: string; description: string; subjects_affected: string | null; est_count: number | null; severity: string | null; notification_required: string;
      containment: string | null; remediation: string | null; past_deadline: boolean; reg: string | null; ds_sent: boolean }>(`select b.id, to_char(b.aware_at at time zone 'Africa/Lagos', 'YYYY-MM-DD') as aware_on,
        b.description, b.subjects_affected, b.est_count, b.severity, b.notification_required, b.containment, b.remediation, b.deadline_at < now() as past_deadline,
        case when r.sent_at is null then null when r.sent_at <= b.deadline_at then 'on_time' else 'late' end as reg, s.sent_at is not null as ds_sent
      from breaches b left join breach_notifications r on r.breach_id = b.id and r.audience = 'regulator' left join breach_notifications s on s.breach_id = b.id and s.audience = 'data_subjects'
      where b.client_id = $1 and (b.aware_at at time zone 'Africa/Lagos')::date between $2 and $3 order by b.aware_at`, [clientId, h.start, h.end]);
    const incidents = await q<{ number: string; data: Record<string, string> }>(`select number, data from incidents where client_id = $1
      and coalesce(nullif(data->>'discovered_on', ''), data->>'date_reported') between $2 and $3 order by number`, [clientId, h.start, h.end]);
    const trainings = await q<{ kind: string; title: string | null; held_on: string; status: string; actual: number | null; planned: number | null; audience: string | null }>(`select kind, title,
        coalesce(completed_on, starts_on)::text as held_on, status, actual_participants as actual, planned_participants as planned, audience from trainings
      where client_id = $1 and status <> 'cancelled' and coalesce(completed_on, starts_on) between $2 and $3 order by starts_on`, [clientId, h.start, h.end]);
    const closed = dsars.filter((d) => d.closed_on), onTime = closed.filter((d) => d.closed_on! <= d.deadline_on).length;
    const late = dsars.filter((d) => (d.closed_on ? d.closed_on > d.deadline_on : d.deadline_on < today)).length;
    const incs = incidents.map((i) => ({ ...i, x: incidentStatus(i.data, today) }));
    const mustNotify = breaches.filter((b) => b.notification_required === "yes").length + incs.filter((i) => i.data.ndpc_required === "Yes").length;
    const notifiedOnTime = breaches.filter((b) => b.reg === "on_time").length + incs.filter((i) => i.x.status === "Notified within 72h").length;
    const notifyDue = breaches.filter((b) => b.notification_required === "yes" && (b.reg || b.past_deadline)).length + incs.filter((i) => ["Notified within 72h", "Notified late", "Overdue"].includes(i.x.status)).length;
    const trained = trainings.filter((t) => t.status === "completed" && ["general_staff", "role_based", "management", "champion"].includes(t.kind)).reduce((s, t) => s + (t.actual ?? 0), 0);
    return { dsars, closed: closed.length, onTime, late, dsarDue: dsars.filter((d) => d.closed_on || d.deadline_on < today).length, breaches, incidents: incs, mustNotify, notifiedOnTime, notifyDue, trainings, trained };
  };
  const now = await activity(p), before = await activity(prev);

  return { p, prev, today, org, a, str, client: c, score, parts, car, ropa, dpias, docs, assessments, gaps, findings, remediation, evidenceNames, now, before,
    submittedTo: opts.submittedTo?.trim() || null, staff: Number(a.org_staff_count) || 0 };
}
export type SemiAnnual = Awaited<ReturnType<typeof loadSemiAnnual>>;

// ---------- Report ----------

type Check = { done: number; total: number; note: string };
type Rating = "C" | "PC" | "NC" | "N/A" | "Not assessed";
const rate = (checks: Check[], na = false): Rating => {
  if (na) return "N/A";
  const done = checks.reduce((s, x) => s + x.done, 0), total = checks.reduce((s, x) => s + x.total, 0);
  return !total ? "Not assessed" : done >= total ? "C" : done === 0 ? "NC" : "PC";
};
const RATING_COLOR: Record<Rating, string> = { C: "#1E7A4C", PC: "#B26A00", NC: "#B42318", "N/A": "#5F6878", "Not assessed": "#5F6878" };
const band = (s: number) => (s >= 80 ? "High" : s >= 60 ? "Substantial" : s >= 40 ? "Moderate" : "Low");

export function semiAnnualHtml(d: SemiAnnual) {
  const o = esc(d.org), N = d.now, B = d.before, P = d.p;
  const inProgress = P.end > d.today;
  const periodText = `${fmtDate(P.start)} to ${fmtDate(P.end)}`;
  const dpo = d.str("dpo_name");
  const dpoText = dpo ? esc(dpo) : todo("DPO name");

  // CAR checklist items by question (the client's checklist for its current audit year).
  const carCheck = (re: RegExp, label: string): Check => {
    const xs = d.car.filter((i) => re.test(i.item_text) && i.status !== "not_applicable");
    const done = xs.filter((i) => i.status === "complete").length;
    return { done, total: xs.length, note: xs.length ? `CAR checklist (${label}): ${done} of ${xs.length} complete` : "" };
  };
  const carItem = (re: RegExp) => d.car.find((i) => re.test(i.item_text));
  const carCat = (k: string, label: string): Check => {
    const xs = d.car.filter((i) => i.category_key === k && i.status !== "not_applicable");
    const done = xs.filter((i) => i.status === "complete").length;
    return { done, total: xs.length, note: xs.length ? `${label}: ${done} of ${xs.length} CAR checklist items complete` : "" };
  };
  const count = (done: number, total: number, note: string): Check => ({ done, total, note });

  const active = d.ropa.filter((r) => r.state === "active");
  const docOf = (k: string) => d.docs.filter((x) => x.template_key === k);
  const docState = (k: string) => { const xs = docOf(k); return !xs.length ? null : xs.some((x) => DONE.has(x.status)) ? "approved" : "draft"; };
  const docCheck = (k: string, label: string): Check => { const s = docState(k); return count(s === "approved" ? 1 : 0, 1, `${label}: ${s === "approved" ? "approved" : s === "draft" ? "drafted, not yet approved" : "not yet prepared in DPO Copilot"}`); };
  const ofKind = (k: string) => d.assessments.filter((x) => x.kind === k);
  const lia = ofKind("lia"), tia = ofKind("tia"), tpra = ofKind("tpra");
  const tpraSigned = tpra.filter((x) => x.answers?.dpa_status === "Signed").length;
  const transfersNo = /^no$/i.test(String(d.a.transfers_yes ?? "")) && !active.some((r) => r.has_transfer) && !tia.length;

  // Departments with data mapping.
  const depts = list(d.a.org_departments);
  const mappedDepts = new Set(active.map((r) => (r.department ?? "").trim().toLowerCase()).filter(Boolean));
  const deptTotal = depts.length || Number(d.a.org_department_count) || 0;
  const deptMapped = depts.length ? depts.filter((x) => mappedDepts.has(x.trim().toLowerCase())).length : Math.min(mappedDepts.size, deptTotal);

  // DPIAs.
  const maxRisk = (body: string) => { try { return Math.max(0, ...((JSON.parse(body || "{}").risks_list ?? []) as { likelihood: number; impact: number }[]).map((r) => r.likelihood * r.impact)); } catch { return 0; } };
  const mitigations = (body: string) => { try { return ((JSON.parse(body || "{}").risks_list ?? []) as { mitigation?: string; likelihood: number; impact: number }[]).filter((r) => r.mitigation?.trim()).sort((x, y) => y.likelihood * y.impact - x.likelihood * x.impact).slice(0, 2).map((r) => cut(r.mitigation, 120)).join("; "); } catch { return ""; } };
  const inPeriod = (x: string | null) => !!x && x >= P.start && x <= P.end;
  const dpiaDone = d.dpias.filter((x) => DONE.has(x.status) && inPeriod(x.approved_on));
  const dpiaOpen = d.dpias.filter((x) => !DONE.has(x.status));
  const dpiaRows = d.dpias.filter((x) => !DONE.has(x.status) || inPeriod(x.approved_on) || inPeriod(x.created_on));
  const highRisk = active.filter((r) => r.is_high_risk);
  const noDpia = highRisk.filter((r) => !r.has_dpia && inPeriod(r.created_on));

  const staffPct = d.staff ? Math.min(100, pctOf(N.trained, d.staff)!) : null;
  const sessions = N.trainings.filter((t) => t.status === "completed");

  // Section 4: the seventeen GAID areas.
  const lawful = active.filter((r) => r.lawful_basis).length;
  const consentUsed = active.some((r) => r.lawful_basis === "consent");
  const sensitive = active.filter((r) => r.involves_sensitive);
  const retention = active.filter((r) => r.retention_period?.trim()).length;
  const AREAS: [string, Check[], boolean?][] = [
    ["Governance, accountability and DPO designation", [carCat("governance", "Part 1 governance")]],
    ["Data inventory and Records of Processing Activities (RoPA)", [count(active.length ? 1 : 0, 1, `${plural(active.length, "processing activity", "processing activities")} recorded in the RoPA`), ...(deptTotal ? [count(deptMapped, deptTotal, `${deptMapped} of ${deptTotal} departments mapped`)] : [])]],
    ["Lawful basis for processing identified and documented", [count(lawful, active.length, `${lawful} of ${active.length} processing activities have a documented lawful basis`), carCheck(/lawful basis/i, "lawful basis")]],
    ["Consent management (valid, specific, withdrawable, recorded)", consentUsed ? [docCheck("consent_form", "Consent form")] : [], !consentUsed && active.length > 0],
    ["Privacy notices and transparency", [docCheck("privacy_notice", "Privacy notice")]],
    ["Processing of sensitive personal data and children's data", [carCheck(/sensitive personal data|vulnerable/i, "sensitive data"), ...(sensitive.length ? [count(sensitive.filter((r) => r.has_dpia).length, sensitive.length, `${sensitive.filter((r) => r.has_dpia).length} of ${sensitive.length} sensitive processing activities covered by a DPIA`)] : [])]],
    ["Data subject rights procedures", N.dsarDue ? [count(N.onTime, N.dsarDue, `${N.onTime} of ${N.dsarDue} requests due this period answered on time`)] : [carCheck(/DSAR|complaint/i, "requests and complaints")]],
    ["Data Protection Impact Assessments (DPIA)", [...(highRisk.length ? [count(highRisk.filter((r) => r.has_dpia).length, highRisk.length, `${highRisk.filter((r) => r.has_dpia).length} of ${highRisk.length} high-risk processing activities covered by a DPIA`)] : []), carCheck(/DPIA|privacy impact/i, "DPIA")]],
    ["Personal data breach management and notification", N.notifyDue ? [count(N.notifiedOnTime, N.notifyDue, `${N.notifiedOnTime} of ${N.notifyDue} notifiable breaches reported to the NDPC within 72 hours`)] : [carCheck(/breach/i, "breach records and notification")]],
    ["Cross-border data transfer safeguards", [carCat("cross_border_transfer", "Part 5 transfers"), ...(tia.length ? [count(tia.filter((x) => x.status === "approved").length, tia.length, `${tia.filter((x) => x.status === "approved").length} of ${tia.length} transfer risk assessments approved`)] : [])], transfersNo],
    ["Data processor / third-party contracts and due diligence", tpra.length ? [count(tpraSigned, tpra.length, `${tpraSigned} of ${tpra.length} processors with a signed data processing agreement`), count(tpra.filter((x) => x.status === "approved").length, tpra.length, `${tpra.filter((x) => x.status === "approved").length} of ${tpra.length} third-party risk assessments approved`)] : []],
    ["Data security: technical and organisational measures", [carCat("technology", "Part 3 technology and security")]],
    ["Data retention, archiving and secure disposal", [docCheck("data_retention_policy", "Data retention policy"), ...(active.length ? [count(retention, active.length, `${retention} of ${active.length} processing activities have a retention period`)] : []), carCheck(/retention|deletion/i, "retention")]],
    ["Training and awareness", [count(sessions.length ? 1 : 0, 1, sessions.length ? `${plural(sessions.length, "training session")} delivered this period` : "No training session recorded as delivered this period"), carCheck(/training|capacity building/i, "training")]],
    ["NDPC registration, fees and Compliance Audit Return (CAR)", [carCheck(/registered with the NDPC/i, "NDPC registration")]],
    ["Privacy by design and by default in systems and projects", [carCheck(/considered during new technology|new technologies/i, "new technology")]],
    ["CCTV, biometrics, direct marketing and emerging technologies (AI, etc.)", [carCheck(/profiling or marketing/i, "profiling and marketing")]],
  ];
  const areas = AREAS.map(([name, checks, na]) => ({ name, rating: rate(checks, !!na), note: na ? (name.startsWith("Cross") ? "No transfers of personal data outside Nigeria reported" : "No processing relies on consent") : checks.map((x) => x.note).filter(Boolean).join(". ") }));
  const tally = (r: Rating) => areas.filter((x) => x.rating === r).length;

  // KPIs, this period and the one before where the records allow.
  const vendorPct = pctOf(tpraSigned, tpra.length), dpiaPct = pctOf(highRisk.filter((r) => r.has_dpia).length, highRisk.length);
  const remDone = d.remediation.filter((r) => r.status === "completed").length;
  const trend = (now: number | null, then: number | null) => (now === null || then === null ? "–" : now > then ? `↑ (${then}% last period)` : now < then ? `↓ (${then}% last period)` : "→ unchanged");
  const dsarPct = pctOf(N.onTime, N.dsarDue), breachPct = pctOf(N.notifiedOnTime, N.notifyDue);
  const prevStaff = d.staff ? Math.min(100, pctOf(B.trained, d.staff)!) : null;

  // Movement in the period: setbacks if breaches or requests ran late; progress if work was completed in it; otherwise the position held.
  const setbacks = N.notifiedOnTime < N.notifyDue || N.late > 0;
  const progressed = d.remediation.some((r) => r.status === "completed" && inPeriod(r.date_closed)) || dpiaDone.length > 0 || sessions.length > 0;
  const progress = setbacks ? "experienced setbacks" : progressed ? "made progress" : "maintained its position";
  const regItem = carItem(/registered with the NDPC/i), regNo = carItem(/NDPC registration number/i)?.answer?.trim();
  const classification = d.client.mi_class === "major_importance" ? "Data Controller / Processor of Major Importance" : d.client.mi_class === "not_major_importance" ? "Data Controller / Processor (not of Major Importance)" : null;
  const dpco = d.client.plan === "solo" ? d.client.dpco_name : d.client.firm_name;
  const sector = d.str("org_sector") ?? d.client.sector;

  const row = (cells: string[]) => `<tr>${cells.map((x) => `<td>${x}</td>`).join("")}</tr>`;
  const head = (cells: string[], widths?: string[]) => `<tr>${cells.map((x, i) => `<th${widths?.[i] ? ` style="width:${widths[i]}"` : ""}>${x}</th>`).join("")}</tr>`;
  const ul = (xs: string[]) => `<ul>${xs.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  const yn = (b: boolean | null) => (b === null ? todo("Yes / No") : b ? "Yes" : "No");
  const docsList = d.docs.length ? d.docs.map((x) => `${esc(x.title)} (${esc(STATUS[x.status] ?? x.status)})`).join("; ") : "";
  const policyState = !d.docs.length ? "Not started" : d.docs.every((x) => DONE.has(x.status)) ? "Approved" : d.docs.some((x) => DONE.has(x.status)) ? "Partly approved" : "Draft";

  const TOC = ["Executive Summary", "Introduction, Scope and Legal Basis", "DPO Function and Governance", "Compliance Status Against GAID Requirements", "Data Inventory and Records of Processing",
    "Lawful Basis, Consent and Transparency", "Data Protection Impact Assessments", "Data Subject Rights Requests", "Personal Data Breach Management", "Cross-Border Transfers and Third-Party Management",
    "Information Security Measures", "Training and Awareness", "Audit, Regulatory Engagement and Registration", "Key Performance Indicators", "Key Risks and Challenges",
    "Recommendations and Action Plan for the Next Period", "Conclusion"];

  // Section 8: requests by type.
  const DSAR_TYPES: [string, string[]][] = [["Access", ["access"]], ["Rectification", ["rectification"]], ["Erasure", ["erasure"]], ["Restriction / Objection", ["objection"]], ["Data portability", ["portability"]], ["Automated decision-making", []], ["Withdrawal of consent", []]];
  const dsarRow = (label: string, types: string[] | null) => {
    const xs = types === null ? N.dsars : N.dsars.filter((x) => types.includes(x.request_type));
    const closed = xs.filter((x) => x.closed_on);
    const avg = closed.length ? Math.round(closed.reduce((s, x) => s + (Date.parse(x.closed_on!) - Date.parse(x.received_on)) / 864e5, 0) / closed.length) : null;
    const open = xs.length - closed.length, late = xs.filter((x) => (x.closed_on ? x.closed_on > x.deadline_on : x.deadline_on < d.today)).length;
    const remarks = [open ? `${open} outstanding` : "", late ? `${late} late` : ""].filter(Boolean).join(", ");
    return row([types === null ? "<b>Total</b>" : label, String(xs.length), String(closed.length), avg === null ? "–" : String(avg), types !== null && !types.length ? "Not tracked separately in DPO Copilot" : remarks || (xs.length ? "None outstanding" : "–")]);
  };

  // Section 9: breach reports and the incident register.
  const ndpcCol = (b: SemiAnnual["now"]["breaches"][number]) => b.notification_required === "no" ? "N/A (not required)" : b.reg === "on_time" ? "Yes" : b.reg === "late" ? "Yes, late" : b.past_deadline ? "No (overdue)" : b.notification_required === "unknown" ? "Being assessed" : "Pending";
  const incNdpc: Record<string, string> = { "Not required": "N/A (not required)", "To be assessed": "Being assessed", "Notified within 72h": "Yes", "Notified late": "Yes, late", Overdue: "No (overdue)", Pending: "Pending" };
  const breachRows = [
    ...N.breaches.map((b) => row([esc(reference(b.id)), esc(fmtDate(b.aware_on)), esc(cut(b.description, 140)), esc([b.est_count != null ? b.est_count.toLocaleString("en-NG") : "", b.subjects_affected ?? ""].filter(Boolean).join(" · ") || "Not recorded"), ndpcCol(b), b.notification_required === "no" ? "N/A" : b.ds_sent ? "Yes" : "No"])),
    ...N.incidents.map((i) => { const x = i.data; return row([esc(i.number), x.discovered_on ? esc(fmtDate(x.discovered_on)) : "Not recorded", esc(cut([x.incident_type, x.title].filter(Boolean).join(": "), 140)), esc([x.subjects_count, x.subjects_type].filter(Boolean).join(" · ") || "Not recorded"), incNdpc[i.x.status] ?? esc(i.x.status), x.subjects_notified === "Yes" ? "Yes" : x.subjects_notified === "No" ? "No" : "N/A"]); }),
  ];
  const highBreaches = N.breaches.filter((b) => b.severity === "high").length + N.incidents.filter((i) => ["High", "Critical"].includes(i.data.severity)).length;
  const nearMiss = N.incidents.filter((i) => i.data.ndpc_required === "No" && i.data.risk === "Unlikely").length;
  const lessons = [...N.incidents.flatMap((i) => [i.data.root_cause, i.data.lessons].filter(Boolean).map((t) => `${esc(i.number)}: ${esc(cut(t, 200))}`))];
  const corrective = [...N.breaches.flatMap((b) => [b.containment, b.remediation].filter(Boolean).map((t) => `${esc(reference(b.id))}: ${esc(cut(t, 200))}`)), ...N.incidents.flatMap((i) => [i.data.containment, i.data.remediation].filter(Boolean).map((t) => `${esc(i.number)}: ${esc(cut(t, 200))}`))];

  // Section 12: training by activity.
  const trainRow = (label: string, kinds: string[]) => {
    const xs = N.trainings.filter((t) => kinds.includes(t.kind));
    if (!xs.length) return row([label, "–", "–", "None recorded this period"]);
    const people = xs.reduce((s, t) => s + (t.actual ?? 0), 0), planned = xs.reduce((s, t) => s + (t.planned ?? 0), 0);
    const done = xs.filter((t) => t.status === "completed").length;
    return row([label, xs.map((t) => esc(fmtDate(t.held_on))).join(", "), people ? String(people) : planned ? `${planned} planned` : "Not recorded", `${done} of ${plural(xs.length, "session")} completed${xs[0].audience ? `; ${esc(cut(xs.map((t) => t.audience).filter(Boolean).join(", "), 120))}` : ""}`]);
  };

  // Section 15: open risks.
  // Section 15: open audit findings and gaps; without any, the non-compliant areas from Section 4.
  const recorded = [...d.findings.map((f) => ({ r: f.observation, lvl: f.risk, m: f.recommendation ?? "" })), ...d.gaps.map((g) => ({ r: g.message, lvl: g.severity, m: g.next_action }))];
  const risks = (recorded.length ? recorded : areas.filter((x) => x.rating === "NC").map((x) => ({ r: `Non-compliant: ${x.name}`, lvl: "high", m: `Close the open items (${x.note || "no record yet"}).` }))).slice(0, 8);
  // Section 16: open remediation actions.
  const actions = d.remediation.filter((r) => r.status !== "completed").slice(0, 10);

  // Annex A.
  const has = (re: RegExp) => d.evidenceNames.filter((n) => re.test(n));
  const annex: [string, boolean, string][] = (() => {
    const f = (label: string, re: RegExp, fallback?: [boolean, string]): [string, boolean, string] => { const xs = has(re); return xs.length ? [label, true, `Evidence: ${xs.slice(0, 3).map((x) => cut(x, 60)).join(", ")}`] : fallback ? [label, ...fallback] : [label, false, ""]; };
    return [
      f("DPO appointment letter", /appoint|designation/i),
      ["Data protection policy and procedures", d.docs.some((x) => DONE.has(x.status)), d.docs.some((x) => DONE.has(x.status)) ? "DPO Copilot: Documents" : ""],
      ["Records of Processing Activities (RoPA)", active.length > 0, active.length ? "DPO Copilot: Data inventory (RoPA)" : ""],
      ["Privacy notices (all channels)", docState("privacy_notice") === "approved", docState("privacy_notice") === "approved" ? "DPO Copilot: Documents" : ""],
      ["DPIA reports", d.dpias.some((x) => DONE.has(x.status)), d.dpias.some((x) => DONE.has(x.status)) ? "DPO Copilot: DPIAs" : ""],
      ["Data subject request register", true, "DPO Copilot: Data subject requests"],
      ["Breach register and incident reports", true, "DPO Copilot: Breaches and the Incident register"],
      ["Data processing agreements", tpraSigned > 0, tpraSigned ? "DPO Copilot: Third-party risk (signed agreements)" : ""],
      f("Training records and attendance", /attendance|training|certificate/i, sessions.length ? [true, "DPO Copilot: Training plan"] : undefined),
      f("NDPC registration and CAR filing receipts", /registration|receipt|remita|compliance audit return|\bCAR\b/i),
      f("Security test reports", /penetration|pen.?test|vulnerab|VAPT/i),
      ["Retention schedule and disposal logs", docState("data_retention_policy") === "approved", docState("data_retention_policy") === "approved" ? "DPO Copilot: Documents (data retention policy)" : ""],
    ];
  })();

  const body = `
<div style="text-align:center">
<p style="font-size:16pt;font-weight:700;color:#1F3864;text-align:center">${o}</p>
<p style="text-align:center">&nbsp;</p>
<h1 style="text-align:center;font-size:24pt;color:#1F3864">DATA PROTECTION OFFICER (DPO)<br>SEMI-ANNUAL REPORT</h1>
<p style="text-align:center">Nigeria Data Protection Act (NDPA) 2023 and the<br>NDPA General Application and Implementation Directive (GAID) 2025</p>
<p style="text-align:center">&nbsp;</p>
<p style="text-align:center"><b>Reporting Period:</b> ${esc(periodText)}${inProgress ? ` (figures to ${esc(fmtDate(d.today))})` : ""}</p>
<p style="text-align:center"><b>Submitted by:</b> ${dpoText}, Data Protection Officer</p>
<p style="text-align:center"><b>Submitted to:</b> ${d.submittedTo ? esc(d.submittedTo) : todo("Chief Executive / Board / Management Committee")}</p>
<p style="text-align:center"><b>Date of Report:</b> ${esc(fmtDate(d.today))}</p>
<p style="text-align:center">&nbsp;</p>
<p style="text-align:center;color:#C00000;font-weight:700">CONFIDENTIAL – FOR MANAGEMENT AND REGULATORY USE ONLY</p>
</div>

<div class="break"><h1>Document Control</h1>
<table>
<tr><td class="k" style="background:#D9E2F3">Document title</td><td>DPO Semi-Annual Report</td></tr>
<tr><td class="k" style="background:#D9E2F3">Organisation</td><td>${o}</td></tr>
<tr><td class="k" style="background:#D9E2F3">NDPC registration / DPCO ref.</td><td>${regNo ? esc(regNo) : regItem?.status === "not_applicable" ? "Not applicable" : todo("Registration No. / Not applicable")}</td></tr>
<tr><td class="k" style="background:#D9E2F3">Classification</td><td>${classification ? esc(classification) : todo("Data Controller / Data Processor of Major Importance / Ordinary Importance")}</td></tr>
<tr><td class="k" style="background:#D9E2F3">Reporting period</td><td>${esc(periodText)}</td></tr>
<tr><td class="k" style="background:#D9E2F3">Prepared by</td><td>${dpoText}, Data Protection Officer</td></tr>
<tr><td class="k" style="background:#D9E2F3">Reviewed by</td><td>${todo("Name, Designation")}</td></tr>
<tr><td class="k" style="background:#D9E2F3">Approved by</td><td>${todo("Name, Designation")}</td></tr>
<tr><td class="k" style="background:#D9E2F3">Version / Status</td><td>v1.0 – Draft</td></tr>
</table>
<h2>Table of Contents</h2>
<ol>${TOC.map((t) => `<li>${t}</li>`).join("")}</ol>
<p>Annex A: Evidence and Documents Checklist</p>
</div>

<div class="break"><h1>1. Executive Summary</h1>
<p>This report presents the activities, compliance status, risks and recommendations of the Data Protection Officer (DPO) of ${o} for the period ${esc(periodText)}, in line with the Nigeria Data Protection Act (NDPA) 2023 and the General Application and Implementation Directive (GAID) 2025 issued by the Nigeria Data Protection Commission (NDPC).</p>
<p>Key highlights for the period:</p>
${ul([
  d.score === null ? `Overall compliance rating: not yet measured (no compliance work recorded yet).` : `Overall compliance rating: <b>${d.score}%</b> (${band(d.score)}) against the GAID compliance framework.`,
  `${N.dsars.length} data subject request${N.dsars.length === 1 ? "" : "s"} received; ${N.onTime} closed within the statutory timeline.`,
  `${N.breaches.length + N.incidents.length} personal data breach${N.breaches.length + N.incidents.length === 1 ? "" : "es"} or incident${N.breaches.length + N.incidents.length === 1 ? "" : "s"} recorded, of which ${N.notifiedOnTime} ${N.notifiedOnTime === 1 ? "was" : "were"} notified to the NDPC within 72 hours${N.mustNotify ? ` (${N.mustNotify} required notification)` : ""}.`,
  `${dpiaDone.length} Data Protection Impact Assessment${dpiaDone.length === 1 ? "" : "s"} (DPIAs) completed; ${dpiaOpen.length} in progress.`,
  `${N.trained} staff trained${staffPct !== null ? ` (${staffPct}% of workforce)` : ""}; training sessions delivered: ${sessions.length}.`,
  `Top priority actions for the next period are set out in Section 16.`,
])}
</div>

<h1>2. Introduction, Scope and Legal Basis</h1>
<h2>2.1 Purpose of the Report</h2>
<p>The report enables management to oversee the organisation's data protection programme, demonstrates accountability under the NDPA, and provides an evidence trail for the Annual Compliance Audit Return (CAR) and any NDPC inquiry.</p>
<h2>2.2 Legal and Regulatory Framework</h2>
${ul(["Nigeria Data Protection Act (NDPA) 2023", "NDPA General Application and Implementation Directive (GAID) 2025", "Relevant NDPC guidance notices, circulars and registration requirements",
  `Sector-specific laws and regulations applicable to the organisation: ${sector && REGULATORS[sector] ? esc(REGULATORS[sector]) : todo("e.g. CBN, NCC, NAICOM, NUC, NHIA")}`,
  "Constitution of the Federal Republic of Nigeria 1999 (as amended), s.37 (right to privacy)"])}
<h2>2.3 Scope</h2>
<p>The review covers all departments, systems, vendors and processing activities involving personal data at ${o}${depts.length ? `, including ${esc(depts.slice(0, 12).join(", "))}${depts.length > 12 ? " and others" : ""}` : ""}. Methodology: document review, interviews, system walkthroughs, review of registers and logs, and sampling of records.</p>

<h1>3. DPO Function and Governance</h1>
<table>
${head(["Governance Area", "Status / Evidence", "Remarks"], ["38%", "32%", "30%"])}
${row(["DPO formally designated in writing", dpo ? `Yes – ${esc(dpo)}` : carItem(/designated Data Protection Officer/i)?.status === "complete" ? "Yes" : todo("Yes / No – letter ref./date"), esc(carItem(/member of staff or a consultant/i)?.answer ?? "") || todo("")])}
${row(["DPO contact details published (website, privacy notice) and communicated to NDPC", (() => { const c2 = !!(d.str("dpo_email") || d.str("dpo_phone")), pn = docState("privacy_notice") === "approved"; return c2 && pn ? "Yes" : c2 || pn ? "Partial" : "No"; })(), [d.str("dpo_email") ? `Email: ${esc(d.str("dpo_email"))}` : "", d.str("dpo_phone") ? `Phone: ${esc(d.str("dpo_phone"))}` : "", `Privacy notice ${docState("privacy_notice") === "approved" ? "approved" : docState("privacy_notice") ? "in draft" : "not yet prepared"}`].filter(Boolean).join("; ")])}
${row(["DPO independence and direct reporting line to top management", todo("Yes / No"), todo("")])}
${row(["No conflict of interest in DPO's other duties", todo("Confirmed / Under review"), todo("")])}
${row(["DPO qualifications and continuing professional development", [d.str("dpo_cdpo_body") ? `Certified by ${esc(d.str("dpo_cdpo_body"))}${d.str("dpo_cdpo_number") ? ` (No. ${esc(d.str("dpo_cdpo_number"))})` : ""}` : "", d.str("dpo_cdpo_expires") ? `valid to ${esc(fmtDate(d.str("dpo_cdpo_expires")!))}` : ""].filter(Boolean).join(", ") || todo("Certifications / hours completed"), (() => { const cpd = N.trainings.filter((t) => t.kind === "cpd" || t.kind === "dpo_certification"); return cpd.length ? `${plural(cpd.length, "CPD / certification session")} this period` : "No CPD session recorded this period"; })()])}
${row(["Adequate budget, staff and tools allocated to DPO office", todo("Adequate / Inadequate"), todo("")])}
${row(["Data Protection Champions / Focal Persons appointed per department", `${todo("__")} of ${deptTotal || todo("__")} departments`, (() => { const ch = N.trainings.filter((t) => t.kind === "champion"); return ch.length ? `${plural(ch.length, "champion training session")} this period` : "No champion training recorded this period"; })()])}
${row(["Data protection policy suite approved and in force", policyState, docsList || "No policy documents in DPO Copilot yet"])}
${row(["Data Protection / Privacy Committee meetings held", `${todo("__")} meetings held`, todo("")])}
</table>

<h1>4. Compliance Status Against GAID Requirements</h1>
<p>Rating key: C = Compliant; PC = Partially Compliant; NC = Non-Compliant; N/A = Not Applicable. Ratings are drawn from the client's records in DPO Copilot (CAR checklist${d.client.car_audit_year ? ` ${d.client.car_audit_year}` : ""}, RoPA, assessments, registers and documents); "Not assessed" means no record yet covers the area.</p>
<table>
${head(["S/N", "GAID / NDPA Requirement Area", "Rating", "Findings and Evidence"], ["6%", "36%", "12%", "46%"])}
${areas.map((x, i) => row([String(i + 1), esc(x.name), `<span style="color:${RATING_COLOR[x.rating]};font-weight:700">${x.rating}</span>`, esc(x.note) || "No record in DPO Copilot yet"])).join("\n")}
</table>
<p>Overall compliance score: <b>${d.score === null ? "not yet measured" : `${d.score}%`}</b> (computed as the average of the measurable parts of the compliance score: ${d.parts.map((x) => `${esc(x.label[0].toLowerCase() + x.label.slice(1))} ${x.pct === null ? "not measured" : `${x.pct}%`}`).join("; ")}). Areas: ${tally("C")} compliant, ${tally("PC")} partially compliant, ${tally("NC")} non-compliant${tally("Not assessed") ? `, ${tally("Not assessed")} not assessed` : ""}. Movement since last report: ${todo("Improved / Declined / Unchanged by __ percentage points")}.</p>

<h1>5. Data Inventory and Records of Processing</h1>
${ul([
  `Number of processing activities recorded in the RoPA: ${active.length}. New activities added this period: ${active.filter((r) => inPeriod(r.created_on)).length}.${d.ropa.length > active.length ? ` ${d.ropa.length - active.length} proposed activities are awaiting review.` : ""}`,
  `Departments with completed data mapping: ${deptTotal ? `${deptMapped} of ${deptTotal}` : `${mappedDepts.size} (total number of departments not recorded)`}.`,
  `Categories of personal data processed: ${list(d.a.subjects).length ? esc([...list(d.a.subjects), ...list(d.a.subjects_other)].join(", ")) : todo("e.g. staff, customers, students, patients, vendors")}.`,
  `Categories of sensitive personal data processed and safeguards applied: ${sensitive.length ? esc(sensitive.slice(0, 6).map((r) => `${r.purpose}${r.data_categories ? ` (${cut(r.data_categories, 80)})` : ""}${r.security_measures ? `: ${cut(r.security_measures, 80)}` : ""}`).join("; ")) : "No processing of sensitive personal data recorded."}`,
  `Gaps identified: ${(() => { const g = [deptTotal && deptMapped < deptTotal ? `${deptTotal - deptMapped} department${deptTotal - deptMapped === 1 ? "" : "s"} not yet mapped` : "", active.length - lawful ? `${active.length - lawful} activit${active.length - lawful === 1 ? "y" : "ies"} without a lawful basis` : "", active.length - retention ? `${active.length - retention} without a retention period` : ""].filter(Boolean); return g.length ? g.join("; ") : "None recorded."; })()}`,
])}

<h1>6. Lawful Basis, Consent and Transparency</h1>
${ul([
  `Review of lawful bases relied on: ${(() => { const by: Record<string, number> = {}; for (const r of active) if (r.lawful_basis) by[r.lawful_basis] = (by[r.lawful_basis] ?? 0) + 1; const xs = Object.entries(by).sort((x, y) => y[1] - x[1]); return xs.length ? esc(xs.map(([k, n]) => `${LAWFUL_BASIS[k] ?? k} (${n})`).join(", ")) : "No lawful basis recorded yet."; })()}`,
  `Legitimate interest assessments completed: ${lia.filter((x) => x.status === "approved").length}${lia.length > lia.filter((x) => x.status === "approved").length ? ` (${lia.length - lia.filter((x) => x.status === "approved").length} in draft)` : ""}.`,
  `Consent records audited: ${todo("__ sampled; __ found valid")}.`,
  `Privacy notices reviewed/updated: ${docOf("privacy_notice").length ? esc(docOf("privacy_notice").map((x) => `${x.title} (${STATUS[x.status] ?? x.status})`).join("; ")) : todo("list channels – website, app, forms, CCTV signage")}.`,
  `Issues noted: ${active.length - lawful ? `${active.length - lawful} processing activit${active.length - lawful === 1 ? "y has" : "ies have"} no documented lawful basis.` : "None recorded."}`,
])}

<h1>7. Data Protection Impact Assessments</h1>
<table>
${head(["Project / System", "Department", "Risk Level", "Status", "Key Mitigations"], ["24%", "16%", "12%", "16%", "32%"])}
${dpiaRows.length ? dpiaRows.map((x) => { const r = maxRisk(x.body); return row([esc(x.system_name ? `${x.title} (${x.system_name})` : x.title), esc(x.department ?? "–"), r ? `${riskLevel(r)} (${r})` : "Not scored", esc(STATUS[x.status] ?? x.status), esc(mitigations(x.body)) || "–"]); }).join("\n") : row(["No DPIA started or completed this period", "–", "–", "–", "–"])}
</table>
<p>Projects commenced without a DPIA this period: ${noDpia.length}.${noDpia.length ? ` ${esc(noDpia.map((r) => r.purpose).join("; "))}. Corrective action: complete a DPIA for each before processing continues.` : ""}</p>

<h1>8. Data Subject Rights Requests</h1>
<table>
${head(["Request Type", "Received", "Closed", "Average Days", "Outstanding / Remarks"], ["26%", "12%", "12%", "14%", "36%"])}
${DSAR_TYPES.map(([label, types]) => dsarRow(label, types)).join("\n")}
${dsarRow("Total", null)}
</table>
<p>Requests are required to be handled within the statutory timeline (generally one month). Requests answered late: ${N.late}.${N.late ? ` Reasons and remedial steps: ${todo("")}` : ""}</p>

<h1>9. Personal Data Breach Management</h1>
<table>
${head(["Ref.", "Date Detected", "Nature / Cause", "Data Subjects Affected", "NDPC Notified (≤72h)", "Data Subjects Notified"], ["13%", "13%", "30%", "16%", "14%", "14%"])}
${breachRows.length ? breachRows.join("\n") : row(["–", "–", "No breach or incident recorded this period", "–", "N/A", "N/A"])}
</table>
${ul([
  `Total incidents recorded: ${N.breaches.length + N.incidents.length}${N.breaches.length && N.incidents.length ? ` (${N.breaches.length} breach report${N.breaches.length === 1 ? "" : "s"}, ${N.incidents.length} incident register entr${N.incidents.length === 1 ? "y" : "ies"})` : ""}; high-risk breaches: ${highBreaches}; near misses: ${nearMiss}.`,
  `Breach response plan tested this period: ${todo("Yes / No – date and outcome")}`,
  `Root-cause analysis and lessons learned: ${lessons.length ? lessons.slice(0, 4).join("; ") : N.breaches.length + N.incidents.length ? todo("") : "Not applicable: no incident this period."}`,
  `Corrective and preventive actions: ${corrective.length ? corrective.slice(0, 4).join("; ") : N.breaches.length + N.incidents.length ? todo("") : "Not applicable: no incident this period."}`,
])}

<h1>10. Cross-Border Transfers and Third-Party Management</h1>
<h2>10.1 Cross-Border Transfers</h2>
${transfersNo ? "<p>No transfers of personal data outside Nigeria were reported for the period.</p>" : ul([
  `Transfers identified: ${tia.length ? esc(tia.map((x) => [x.answers?.destination, x.answers?.recipient || x.title, x.answers?.purpose].filter(Boolean).join(" / ")).join("; ")) : list(d.a.transfer_countries).length ? esc(list(d.a.transfer_countries).join(", ")) : todo("country / recipient / purpose")}.`,
  `Transfer mechanism relied on: ${(() => { const m = [...new Set(tia.map((x) => mechanismLabel(x.answers?.mechanism)).filter(Boolean))]; return m.length ? esc(m.join(", ")) : d.str("transfer_safeguard") ? esc(d.str("transfer_safeguard")) : todo("adequacy / binding corporate rules / contractual clauses / consent / other permitted basis"); })()}.`,
  `Transfer impact or risk assessments completed: ${tia.filter((x) => x.status === "approved").length}${tia.length > tia.filter((x) => x.status === "approved").length ? ` (${tia.length - tia.filter((x) => x.status === "approved").length} in draft)` : ""}.`,
])}
<h2>10.2 Data Processors and Vendors</h2>
<table>
${head(["Vendor / Processor", "DPA Signed", "Due Diligence Done", "Risk Rating"], ["40%", "20%", "20%", "20%"])}
${tpra.length ? tpra.map((x) => row([esc(x.answers?.vendor || x.title), x.answers?.dpa_status === "Signed" ? "Yes" : `No${x.answers?.dpa_status && x.answers.dpa_status !== "Not started" ? ` (${esc(x.answers.dpa_status)})` : ""}`, x.status === "approved" ? "Yes" : "In progress", esc(x.rating ?? "Not rated")])).join("\n")
  : list(d.a.recipients).length ? list(d.a.recipients).slice(0, 8).map((r) => row([esc(r), todo("Yes/No"), "No (not yet assessed)", "Not rated"])).join("\n") : row(["No processor recorded", "–", "–", "–"])}
</table>

<h1>11. Information Security Measures</h1>
${(() => { const st = (re: RegExp) => { const i = carItem(re); return i ? `${i.status === "complete" ? "in place" : i.status === "in_progress" ? "in progress" : i.status === "not_applicable" ? "not applicable" : "not yet evidenced"}${i.answer?.trim() ? ` (${esc(cut(i.answer, 80))})` : ""}` : null; };
  const sec = [...list(d.a.security), ...(d.str("security_other") ? [d.str("security_other")!] : [])];
  return ul([
    `Access control and privilege reviews: ${[st(/access to personal data limited/i) && `access limited to authorised personnel: ${st(/access to personal data limited/i)}`, st(/access controls sufficient/i) && `access controls sufficient: ${st(/access controls sufficient/i)}`, sec.some((x) => /access|multi-factor/i.test(x)) ? esc(sec.filter((x) => /access|multi-factor/i.test(x)).join(", ")) : ""].filter(Boolean).join("; ") || todo("")}`,
    `Encryption (at rest / in transit), backups and logging: ${sec.filter((x) => /encrypt|backup|logging/i.test(x)).length ? esc(sec.filter((x) => /encrypt|backup|logging/i.test(x)).join(", ")) : todo("")}${st(/Disaster Recovery Plan/i) ? `; disaster recovery plan: ${st(/Disaster Recovery Plan/i)}` : ""}`,
    `Vulnerability assessments / penetration tests: ${has(/penetration|pen.?test|vulnerab|VAPT/i).length ? `report on file (${esc(has(/penetration|pen.?test|vulnerab|VAPT/i).slice(0, 2).join(", "))})` : todo("date, findings, status")}`,
    `Physical security, CCTV and records storage: ${st(/secure storage/i) ? `secure storage for registers: ${st(/secure storage/i)}` : todo("")}`,
    `Retention schedule implemented and disposals performed: ${docState("data_retention_policy") === "approved" ? "data retention policy approved" : docState("data_retention_policy") ? "data retention policy in draft" : "no retention policy in DPO Copilot yet"}${d.str("retention_default") ? `; usual retention period: ${esc(d.str("retention_default"))}` : ""}. Disposals: ${todo("")}`,
    `Collaboration with ICT / CISO on open security findings: ${(() => { const t = d.car.filter((i) => i.category_key === "technology" && (i.status === "missing" || i.status === "in_progress")).length; return t ? `${plural(t, "technology and security item")} open on the CAR checklist` : d.car.some((i) => i.category_key === "technology") ? "No open technology and security items on the CAR checklist" : todo(""); })()}`,
  ]); })()}

<h1>12. Training and Awareness</h1>
<table>
${head(["Activity", "Date", "Participants", "Coverage / Outcome"], ["34%", "20%", "14%", "32%"])}
${trainRow("General staff data protection training", ["general_staff"])}
${trainRow("Role-based training (HR, ICT, Customer Service)", ["role_based"])}
${trainRow("Management / Board briefing", ["management"])}
${row(["Awareness campaign (posters, emails, quizzes)", todo(""), todo(""), todo("")])}
${N.trainings.some((t) => ["champion", "cpd", "dpo_certification"].includes(t.kind)) ? [trainRow(TRAININGS.champion.name, ["champion"]), trainRow("DPO certification and CPD", ["cpd", "dpo_certification"])].join("\n") : ""}
</table>

<h1>13. Audit, Regulatory Engagement and Registration</h1>
${ul([
  `NDPC registration status and renewal due date: ${regItem ? `${regItem.status === "complete" || /^y/i.test(regItem.answer ?? "") ? "Registered" : regItem.status === "missing" ? "Not registered or not evidenced" : `Being confirmed${regItem.answer ? ` (${esc(cut(regItem.answer, 60))})` : ""}`}${regNo ? `, registration number ${esc(regNo)}` : ""}` : todo("")}; renewal due: ${todo("date")}`,
  `Compliance Audit Return (CAR) status: ${d.client.car_due ? `${d.client.car_due < d.today ? "was due" : "due"} on ${esc(fmtDate(d.client.car_due))}` : todo("filed on __ / due on __ / not applicable")}`,
  `Data Protection Compliance Organisation (DPCO) engaged: ${dpco ? esc(dpco) : todo("Name / N/A")}`,
  `Regulatory correspondence, inspections, inquiries or sanctions: ${todo("")}`,
  `Complaints received from data subjects or regulators: ${esc(carItem(/made complaints/i)?.answer ?? "") || todo("__")}; resolution: ${esc(carItem(/complaints were resolved/i)?.answer ?? "") || todo("")}`,
  `Internal audit or external audit findings closed: ${d.remediation.length ? `${remDone} of ${d.remediation.length} remediation actions${d.client.car_audit_year ? ` (CAR ${d.client.car_audit_year})` : ""}` : d.findings.length ? `0 of ${d.findings.length} open findings` : "No audit findings recorded"}`,
])}

<h1>14. Key Performance Indicators</h1>
<table>
${head(["KPI", "Target", "Actual", "Trend vs Last Period"], ["40%", "16%", "16%", "28%"])}
${row(["Overall compliance score", todo("__%"), d.score === null ? "–" : `${d.score}%`, "–"])}
${row(["Data subject requests closed on time", "100%", pctText(dsarPct), trend(dsarPct, pctOf(B.onTime, B.dsarDue))])}
${row(["Breaches notified to NDPC within 72 hours", "100%", pctText(breachPct), trend(breachPct, pctOf(B.notifiedOnTime, B.notifyDue))])}
${row(["Staff trained", todo("__%"), staffPct === null ? (N.trained ? `${N.trained} people` : "–") : `${staffPct}%`, trend(staffPct, prevStaff)])}
${row(["Departments with completed data mapping", "100%", pctText(pctOf(deptMapped, deptTotal)), "–"])}
${row(["Vendors with signed data processing agreements", "100%", pctText(vendorPct), "–"])}
${row(["High-risk projects with completed DPIA", "100%", pctText(dpiaPct), "–"])}
${row(["Audit findings closed", todo("__%"), pctText(pctOf(remDone, d.remediation.length)), "–"])}
</table>
<p class="note">A dash means there was nothing to measure for the period (for example, no requests fell due). Trends compare with ${esc(fmtDate(d.prev.start))} to ${esc(fmtDate(d.prev.end))}.</p>

<h1>15. Key Risks and Challenges</h1>
<table>
${head(["S/N", "Risk / Challenge", "Rating", "Owner", "Mitigation"], ["6%", "38%", "10%", "14%", "32%"])}
${risks.length ? risks.map((r, i) => row([String(i + 1), esc(cut(r.r, 220)), `<span class="r-${esc(r.lvl)}">${r.lvl === "high" ? "H" : r.lvl === "medium" ? "M" : "L"}</span>`, todo(""), esc(cut(r.m, 200)) || todo("")])).join("\n") : row(["1", "No open risks, gaps or audit findings recorded in DPO Copilot", "–", "–", "–"])}
</table>

<h1>16. Recommendations and Action Plan for the Next Period</h1>
<table>
${head(["S/N", "Action", "Responsible", "Deadline", "Priority"], ["6%", "50%", "16%", "14%", "14%"])}
${actions.length ? actions.map((r, i) => row([String(i + 1), esc(cut(r.recommendation || r.non_conformity, 240)), r.owner ? esc(r.owner) : todo(""), r.target_date ? esc(fmtDate(r.target_date)) : todo(""), r.priority === "high" ? "High" : r.priority === "medium" ? "Medium" : "Low"])).join("\n")
  : [["Close all non-compliant items in Section 4", "High"], ["Complete outstanding DPIAs and RoPA updates", "High"], ["Execute data processing agreements with all vendors", "High"], ["Conduct refresher training and phishing/awareness exercise", "Medium"], ["Test breach response plan through a tabletop exercise", "Medium"], ["Prepare evidence file for the Compliance Audit Return", "High"]].map(([t, pr], i) => row([String(i + 1), t, todo(""), todo(""), pr])).join("\n")}
</table>

<h1>17. Conclusion</h1>
<p>During the reporting period, ${o} ${progress} in meeting its obligations under the NDPA 2023 and the GAID 2025. Management support, timely closure of the action items above and sustained staff awareness remain essential to strengthening the organisation's compliance posture and reducing exposure to regulatory sanctions and reputational harm.</p>
<p>The DPO requests management to review this report, approve the proposed action plan and provide the resources required for its implementation.</p>
<table>
<tr><td style="width:50%"><b>Submitted by:</b><br>Name: ${dpoText}<br>Designation: Data Protection Officer<br>Signature: ____________________<br>Date: ______________</td>
<td style="width:50%"><b>Received / Approved by:</b><br>Name: ____________________<br>Designation: ${todo("CEO / Board Chair / MD")}<br>Signature: ____________________<br>Date: ______________</td></tr>
</table>

<div class="break"><h1>Annex A: Evidence and Documents Checklist</h1>
<table>
${head(["Document / Evidence", "Available", "Location / Reference"], ["45%", "15%", "40%"])}
${annex.map(([label, ok, loc]) => row([label, ok ? "Y" : "N", loc ? esc(loc) : ok ? "" : todo("")])).join("\n")}
</table>
<p class="note">Note: Items highlighted in square brackets are to be completed by the DPO with the organisation's actual data. Figures are drawn from the records kept in DPO Copilot for ${o}. Statutory timelines and thresholds should be confirmed against the current text of the NDPA 2023, the GAID 2025 and any later NDPC notices.</p>
</div>`;

  const css = BASE(`DPO Semi-Annual Report | ${d.org}`) + `
h1 { color: #1F3864; font-size: 15pt; margin-top: 26px; } h2 { color: #2F5496; font-size: 12pt; } th { background: #1F3864; } td.k { background: #D9E2F3; width: 36%; }
h1, h2 { break-after: avoid; } ul { margin: 6px 0 12px; } li { margin: 3px 0; }`;
  return { title: `${d.org} - DPO Semi-Annual Report ${P.key}`, body, css };
}
