import { Field, Hidden } from "@/components/ui";
import { recentHalves } from "@/lib/semi-annual-report";

/** "Generate Semi-Annual Report": the DPO Semi-Annual Report for a half-year, filled from the client's records (PDF or Word). */
export function SemiAnnualForm({ clientId }: { clientId: string }) {
  const halves = recentHalves(4);
  return (
    <details className="group panel" style={{ marginBottom: 16 }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>Generate Semi-Annual Report</summary>
      <p className="meta">The DPO Semi-Annual Report (NDPA 2023 and GAID 2025), filled from the compliance records here: the score, CAR checklist, data inventory, DPIAs, requests, breaches and incidents, processors, transfers, training and the action plan. Anything not recorded is highlighted for the DPO to complete.</p>
      <form method="get" action="/export" target="_blank" style={{ maxWidth: 560 }}>
        <Hidden values={{ kind: "semi-annual", client: clientId }} />
        <Field label="Reporting period" required>
          <select name="period" defaultValue={halves[0].key}>
            {halves.map((h, i) => <option key={h.key} value={h.key}>{h.label}{i === 0 ? " (current)" : ""}</option>)}
          </select>
        </Field>
        <Field label="Submitted to" help="For example: Chief Executive, the Board, or the Management Committee. Leave blank to fill in later.">
          <input name="to" maxLength={120} placeholder="e.g. Board of Directors" />
        </Field>
        <div className="row">
          <button className="btn" name="format" value="pdf">Generate (PDF)</button>
          <button className="btn secondary" name="format" value="doc">Generate (Word)</button>
        </div>
      </form>
    </details>
  );
}
