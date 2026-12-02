// Prior Year Audit Assessment Report (NDPA 2023 / GAID 2025), in the format of the Prior_Year_Audit_Assessment_Report.docx template:
// the status of the prior year audit's findings, from that year's remediation tracker. Completed actions are Closed, actions in
// progress Partially Closed, actions not started Open. Prepared by the DPCO's signatory; generated in the firm workspace only.
import { one } from "./db";
import { answersOf } from "./data";
import { fmtDate, todayWAT } from "./rules";
import { loadTracker, type Action } from "./remediation";
import { CSS as BASE } from "./car-report";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const todo = (s: string) => `<span style="background:#FFF3D6">[${esc(s)}]</span>`;
const isDate = (s: string | null | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

type Status = "Closed" | "Partially Closed" | "Open";
const statusOf = (a: Action): Status => (a.status === "completed" ? "Closed" : a.status === "in_progress" ? "Partially Closed" : "Open");
const FILL: Record<Status, string> = { Closed: "#C6EFCE", "Partially Closed": "#FFEB9C", Open: "#FFC7CE" };
const RISK: Record<string, string> = { high: "High", medium: "Medium", low: "Low" };
const PRIORITY: Record<string, number> = { high: 0, medium: 1, low: 2 };

/** `by`: the signed-in member, named as preparer when the firm has no signatory set. */
export async function loadPriorYear(clientId: string, year: number, period: { start?: string | null; end?: string | null } = {}, by: string | null = null) {
  const rows = await loadTracker(clientId, year);
  const c = (await one(`select c.name, f.name as firm_name, f.signatory_name, f.signatory_credentials, f.signatory_title
    from clients c join doc_firms f on f.id = c.firm_id where c.id = $1`, [clientId]))!;
  const a = await answersOf(clientId);
  const org = typeof a.org_legal_name === "string" && a.org_legal_name.trim() ? a.org_legal_name.trim() : c.name;
  // Assessment period: from the audit report's date (or when the tracker was built) to today, unless typed in.
  const auditDate = (await one<{ d: string | null }>(`select coalesce((select verified_on::text from car_reports where client_id = $1 and audit_year = $2),
      (select min(created_at)::date::text from remediation_actions where client_id = $1 and audit_year = $2)) as d`, [clientId, year]))?.d ?? null;
  const today = todayWAT();
  return {
    year, org, rows, today, firm: c.firm_name as string,
    preparer: (c.signatory_name as string | null) || by, credentials: c.signatory_name ? (c.signatory_credentials as string | null) : null, title: c.signatory_title as string | null,
    start: isDate(period.start) ? period.start! : auditDate, end: isDate(period.end) ? period.end! : today,
  };
}
export type PriorYear = Awaited<ReturnType<typeof loadPriorYear>>;

export function priorYearHtml(d: PriorYear) {
  const o = esc(d.org);
  const items = d.rows.map((a, i) => ({ a, ref: `PY-${String(i + 1).padStart(2, "0")}`, st: statusOf(a), overdue: a.status !== "completed" && !!a.target_date && a.target_date < d.today }));
  const closed = items.filter((x) => x.st === "Closed"), partial = items.filter((x) => x.st === "Partially Closed"), open = items.filter((x) => x.st === "Open");
  const unresolved = [...partial, ...open].sort((x, y) => (PRIORITY[x.a.priority] ?? 3) - (PRIORITY[y.a.priority] ?? 3) || x.ref.localeCompare(y.ref));
  const highOpen = unresolved.filter((x) => x.a.priority === "high");
  const total = items.length, share = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const progress = total ? (closed.length + partial.length / 2) / total : 0;
  const rating = progress >= 0.8 ? "Strong" : progress >= 0.5 ? "Moderate" : progress >= 0.25 ? "Limited" : "Weak";
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  const refs = (xs: typeof items) => xs.map((x) => x.ref).join(", ");
  const finding = (a: Action) => `<b>${esc(a.control_area)}</b>: ${esc(a.non_conformity)}`;
  const evidence = (a: Action) => [a.evidence ? esc(a.evidence) : "", a.files?.length ? `Files: ${esc(a.files.map((f) => f.name).join(", "))}` : ""].filter(Boolean).join("<br>");
  const statusCell = (s: Status) => `<td style="background:${FILL[s]}">${s}</td>`;
  const preparer = d.preparer ? `${esc(d.preparer)}${d.credentials ? `, ${esc(d.credentials)}` : ""}` : todo("Name");
  const by = `${preparer}, ${esc(d.title || "Data Protection Officer")}, ${esc(d.firm)}`;
  const period = `${d.start ? esc(fmtDate(d.start)) : todo("Start date")} to ${esc(fmtDate(d.end))}`;

  const strengths = closed.length ? (() => {
    const byPart = new Map<string, string[]>();
    for (const x of closed) byPart.set(x.a.audit_part, [...(byPart.get(x.a.audit_part) ?? []), x.a.control_area]);
    return [...byPart].sort((x, y) => y[1].length - x[1].length).slice(0, 4).map(([part, areas]) =>
      `${esc(part.replace(/^Part \d+: /, ""))}: ${n(areas.length, "finding")} closed (${esc(areas.slice(0, 4).join(", "))}${areas.length > 4 ? " and others" : ""}).`);
  })() : ["No prior year finding has yet been verified as fully closed."];
  if (closed.length && !highOpen.length && items.some((x) => x.a.priority === "high")) strengths.push("All High-risk findings have been closed.");
  const weaknesses = [
    highOpen.length ? `${n(highOpen.length, "High-risk finding")} remain${highOpen.length === 1 ? "s" : ""} unresolved (${refs(highOpen)}).` : "",
    partial.length ? `${n(partial.length, "action")} ${partial.length === 1 ? "was" : "were"} started but not completed (${refs(partial)}), so effectiveness could not be confirmed.` : "",
    open.filter((x) => !x.a.evidence && !x.a.files?.length).length ? `No corrective action has been evidenced for ${n(open.filter((x) => !x.a.evidence && !x.a.files?.length).length, "finding")} (${refs(open.filter((x) => !x.a.evidence && !x.a.files?.length))}).` : "",
    items.filter((x) => x.overdue).length ? `${n(items.filter((x) => x.overdue).length, "action")} ${items.filter((x) => x.overdue).length === 1 ? "is" : "are"} past the agreed target date (${refs(items.filter((x) => x.overdue))}).` : "",
  ].filter(Boolean);

  const conclusion = !total ? `No prior year findings were recorded for ${o}.`
    : !unresolved.length ? `${o} has closed all ${total} of the prior year's findings. Continued monitoring is recommended to confirm that the corrective actions keep operating effectively.`
    : `${o} has ${closed.length ? `made ${progress >= 0.5 ? "measurable" : "limited"} progress, closing ${closed.length} of the prior year's ${total} findings (${share(closed.length)}%)` : "not yet closed any of the prior year's findings"}. The remaining findings${highOpen.length ? `, particularly the ${n(highOpen.length, "High-rated item")},` : ""} expose the organisation to regulatory and security risks and should be remediated as a priority. A follow-up review is recommended after the agreed target dates to confirm closure.`;

  const body = `
<h1 style="text-align:center;color:#1F3864">PRIOR YEAR AUDIT ASSESSMENT REPORT</h1>
<p style="text-align:center;font-weight:700">Status of Closed and Open Findings: Data Protection Compliance Audit</p>
<p style="text-align:center">Nigeria Data Protection Act (NDPA) 2023 and GAID 2025</p>
<table>
<tr><th style="width:34%">Item</th><th>Details</th></tr>
<tr><td class="k" style="background:#F4F6FA">Organisation audited</td><td>${o}</td></tr>
<tr><td class="k" style="background:#F4F6FA">Prior audit period</td><td>${d.year}</td></tr>
<tr><td class="k" style="background:#F4F6FA">Assessment period</td><td>${period}</td></tr>
<tr><td class="k" style="background:#F4F6FA">Prepared by</td><td>${by}</td></tr>
<tr><td class="k" style="background:#F4F6FA">Report date</td><td>${esc(fmtDate(d.today))}</td></tr>
<tr><td class="k" style="background:#F4F6FA">Classification</td><td>Confidential</td></tr>
</table>

<h2>1. Executive Summary</h2>
<p>This report assesses the progress made by ${o} in addressing the findings raised in the prior year's data protection compliance audit. Each finding was re-tested against the corrective actions reported by management and the supporting evidence provided, with reference to the Nigeria Data Protection Act (NDPA) 2023 and the General Application and Implementation Directive (GAID) 2025.</p>
<p>Of the ${total} prior year finding${total === 1 ? "" : "s"}, ${closed.length} ${closed.length === 1 ? "has" : "have"} been closed, ${partial.length} ${partial.length === 1 ? "is" : "are"} partially closed, and ${open.length} remain${open.length === 1 ? "s" : ""} open.${highOpen.length ? ` ${highOpen.length === 1 ? "One" : String(highOpen.length)} of the unresolved findings ${highOpen.length === 1 ? "is" : "are"} rated High risk and require${highOpen.length === 1 ? "s" : ""} priority attention.` : unresolved.length ? " None of the unresolved findings is rated High risk." : ""} Overall remediation progress is rated ${rating}.</p>
<table>
<tr><th>Status</th><th>Count</th><th>Share</th></tr>
<tr><td style="background:${FILL.Closed}">Closed</td><td>${closed.length}</td><td>${share(closed.length)}%</td></tr>
<tr><td style="background:${FILL["Partially Closed"]}">Partially Closed</td><td>${partial.length}</td><td>${share(partial.length)}%</td></tr>
<tr><td style="background:${FILL.Open}">Open</td><td>${open.length}</td><td>${share(open.length)}%</td></tr>
<tr><td><b>Total findings</b></td><td><b>${total}</b></td><td><b>${total ? 100 : 0}%</b></td></tr>
</table>

<h2>2. Objective and Scope</h2>
<p>The objective was to determine whether management has implemented corrective actions agreed in the prior year audit and whether those actions effectively address the underlying compliance gaps. The assessment covered:</p>
<ul><li>Governance, policy, and accountability arrangements</li><li>Lawful basis, transparency, and records of processing</li><li>Data subject rights, retention, and cross-border transfers</li><li>Security of processing, breach management, and vendor oversight</li><li>Regulatory filings with the Nigeria Data Protection Commission (NDPC)</li></ul>

<h2>3. Methodology</h2>
<p>The assessment involved a review of management's remediation tracker, inspection of policies, registers, and records, walkthroughs and interviews with process owners, and sample testing of operating evidence. A finding was closed only where the action was implemented and operating effectively.</p>
<table>
<tr><th style="width:26%">Status</th><th>Closure criteria</th></tr>
<tr><td style="background:${FILL.Closed}">Closed</td><td>Corrective action fully implemented, evidenced and operating effectively</td></tr>
<tr><td style="background:${FILL["Partially Closed"]}">Partially Closed</td><td>Action started or implemented in part; residual gaps remain</td></tr>
<tr><td style="background:${FILL.Open}">Open</td><td>No effective action evidenced at the time of assessment</td></tr>
</table>

<h2>4. Closed Findings</h2>
${closed.length ? `<p>The following findings were verified as fully remediated.</p>
<table>
<tr><th style="width:8%">Ref</th><th style="width:30%">Prior year finding</th><th style="width:26%">Corrective action verified</th><th style="width:24%">Evidence reviewed</th><th style="width:12%">Status</th></tr>
${closed.map((x) => `<tr><td>${x.ref}</td><td>${finding(x.a)}</td><td>${esc(x.a.recommendation)}${x.a.date_closed ? `<br><span class="muted">Closed ${esc(fmtDate(x.a.date_closed))}</span>` : ""}</td><td>${evidence(x.a) || todo("Evidence reviewed")}</td>${statusCell("Closed")}</tr>`).join("\n")}
</table>` : "<p>No finding has been verified as fully remediated at the time of assessment.</p>"}

<h2>5. Open and Partially Closed Findings</h2>
${unresolved.length ? `<p>The following findings remain unresolved. Target dates should be agreed with management and tracked to closure.</p>
<table>
<tr><th style="width:8%">Ref</th><th style="width:28%">Prior year finding</th><th style="width:26%">Current position</th><th style="width:9%">Risk</th><th style="width:13%">Status</th><th style="width:16%">Target date</th></tr>
${[...items].filter((x) => x.st !== "Closed").map((x) => `<tr><td>${x.ref}</td><td>${finding(x.a)}</td><td>${evidence(x.a) || (x.st === "Partially Closed" ? "Action in progress; evidence of implementation not yet provided" : "No corrective action evidenced")}${x.overdue ? `<br><b style="color:#B42318">Past the target date</b>` : ""}</td><td class="r-${esc(x.a.priority)}">${RISK[x.a.priority] ?? esc(x.a.priority)}</td>${statusCell(x.st)}<td>${x.a.target_date ? esc(fmtDate(x.a.target_date)) : todo("Date")}</td></tr>`).join("\n")}
</table>` : "<p>All prior year findings have been closed.</p>"}

<h2>6. Assessment of Remediation Effectiveness</h2>
<h3>6.1 Strengths</h3>
<ul>${strengths.map((s) => `<li>${s}</li>`).join("")}</ul>
<h3>6.2 Weaknesses</h3>
<ul>${(weaknesses.length ? weaknesses : ["No significant weaknesses were noted in the remediation of the prior year findings."]).map((s) => `<li>${s}</li>`).join("")}</ul>

<h2>7. Recommendations</h2>
${unresolved.length ? `<table>
<tr><th style="width:7%">No.</th><th style="width:55%">Recommendation</th><th style="width:20%">Owner</th><th style="width:18%">Timeline</th></tr>
${unresolved.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.a.recommendation)} (${x.ref})</td><td>${x.a.owner ? esc(x.a.owner) : todo("Owner")}</td><td>${x.a.target_date ? esc(fmtDate(x.a.target_date)) : todo("Date")}</td></tr>`).join("\n")}
</table>` : "<p>No further recommendations: keep the evidence of closure on file for the next audit.</p>"}

<h2>8. Conclusion</h2>
<p>${conclusion}</p>

<h2>9. Management Acknowledgement and Sign-off</h2>
<table>
<tr><th style="width:34%">Role</th><th style="width:26%">Name</th><th style="width:22%">Signature</th><th style="width:18%">Date</th></tr>
<tr><td>Prepared by (DPO)</td><td>${d.preparer ? esc(d.preparer) : todo("Name")}</td><td></td><td></td></tr>
<tr><td>Management representative</td><td>${todo("Name")}</td><td></td><td></td></tr>
<tr><td>Chief Executive / Accounting Officer</td><td>${todo("Name")}</td><td></td><td></td></tr>
</table>`;

  const css = BASE(`Confidential | Prior Year Audit Assessment Report | ${d.org}`) + `
h1 { font-size: 20pt; } h2 { color: #1F3864; font-size: 14pt; break-after: avoid; } h3 { color: #2F5496; } th { background: #1F3864; } td.k { width: 34%; }
table td { height: 22px; }`;
  return { title: `${d.org} - Prior Year Audit Assessment Report ${d.year}`, body, css };
}
