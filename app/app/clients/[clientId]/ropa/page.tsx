import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { requireClient } from "@/lib/auth";
import { q } from "@/lib/db";
import { LAWFUL_BASIS } from "@/lib/templates";
import { Flash, Empty } from "@/components/ui";
import { answersOf } from "@/lib/data";
import { list } from "@/lib/questionnaire";
import { departmentOptions } from "@/lib/ropa-fields";
import { DeptBar } from "@/components/ropa-dept";

const TABS = [["proposed", "Proposed"], ["active", "Active"], ["archived", "Archived"]] as const;
const REQUIRED_ROPA = ["lawful_basis", "data_subjects", "data_categories", "retention_period", "security_measures", "system_owner"] as const;

export default async function Ropa({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { clientId } = await params;
  const sp = await searchParams;
  const { client } = await requireClient(clientId);
  const counts = Object.fromEntries((await q("select state, count(*)::int as n from ropa_entries where client_id = $1 group by state", [clientId])).map((r) => [r.state, r.n]));
  const tab = TABS.some(([t]) => t === sp.tab) ? sp.tab : counts.proposed ? "proposed" : "active";
  const dept = (sp.dept ?? "").trim().slice(0, 120);
  const rows = await q("select * from ropa_entries where client_id = $1 and state = $2" + (dept ? " and lower(department) = lower($3)" : "") + " order by purpose", dept ? [clientId, tab, dept] : [clientId, tab]);
  const used = (await q<{ department: string }>("select distinct department from ropa_entries where client_id = $1 and department is not null and state <> 'archived' order by 1", [clientId])).map((r) => r.department);
  const options = departmentOptions(used, list((await answersOf(clientId)).org_departments));
  const b = `/app/clients/${clientId}/ropa`;
  return (
    <>
      <div className="spread">
        <h2 style={{ marginTop: 0 }}>Records of processing activities</h2>
        <div className="row">
          <a className="btn secondary" href={`/export?kind=ropa&client=${clientId}&format=pdf` + "&cover=only"} target="_blank">Cover letter (PDF)</a><a className="btn secondary" href={`/export?kind=ropa&client=${clientId}&format=doc` + "&cover=only"}>Cover letter (Word)</a>
        </div>
      </div>
      <Flash sp={sp} />
      <DeptBar base={b} options={options} dept={dept} exportBase={`/export?kind=ropa&client=${clientId}`} addHref={client.archived_at ? undefined : `${b}/new`} extra={{ tab }} />
      <nav className="row" aria-label="Filter" style={{ margin: "8px 0 16px" }}>
        {TABS.map(([t, l]) => <Link key={t} href={`${b}?tab=${t}${dept ? `&dept=${encodeURIComponent(dept)}` : ""}`} className={`btn ${t === tab ? "" : "secondary"}`} aria-current={t === tab ? "page" : undefined}>{l} <span className="num">({counts[t] ?? 0})</span></Link>)}
      </nav>
      {rows.length === 0 ? (
        <Empty><p>{dept ? `No ${tab} entries for ${dept} yet. Use "Add entry for ${dept}" above to record its processing activities.` : tab === "proposed" ? "No proposed entries. Complete onboarding to get proposed entries, or add one manually." : tab === "active" ? "No active entries yet. Accept proposed entries or add one." : "Nothing archived."}</p></Empty>
      ) : (
        <div className="tbl-wrap"><table className="register">
          <thead><tr><th>Purpose</th><th>Department</th><th>Lawful basis</th><th>Data categories</th><th>Retention</th><th>Transfer</th></tr></thead>
          <tbody>{rows.map((r) => {
            const missing = REQUIRED_ROPA.filter((k) => !r[k]).length;
            return (
              <tr key={r.id}>
                <td><Link href={`${b}/${r.id}`}>{r.purpose}</Link>
                  {missing > 0 && <div><span className="chip progress"><TriangleAlert aria-hidden />{missing} field{missing > 1 ? "s" : ""} missing</span></div>}
                  {r.involves_sensitive && <div className="meta" style={{ fontWeight: 400 }}>Sensitive data</div>}</td>
                <td data-label="Department">{r.department ?? <span className="meta">Not set</span>}</td>
                <td data-label="Lawful basis">{r.lawful_basis ? LAWFUL_BASIS[r.lawful_basis] : <span className="meta">Not set</span>}</td>
                <td data-label="Data categories" className="small">{r.data_categories ?? "—"}</td>
                <td data-label="Retention">{r.retention_period ?? <span className="meta">Not set</span>}</td>
                <td data-label="Transfer">{r.has_transfer ? (r.transfer_safeguard ? "Yes, safeguarded" : <b style={{ color: "var(--red-700)" }}>Yes, no safeguard</b>) : "No"}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </>
  );
}
