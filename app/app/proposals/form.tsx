import { PROPOSAL_SECTORS, TIERS, TEMPLATES, defaultTerms, type Fin } from "@/lib/proposal";
import { SERVICES, type Line } from "@/lib/invoice";
import { Field, Hidden } from "@/components/ui";
import { Submit } from "@/components/client";
import { saveProposal, invoiceFromProposal } from "./actions";
import { COUNTRY } from "@/lib/country";
import { ProposalTotal, ExtraItems } from "@/components/proposal-total";
import { LineCountTextarea } from "@/components/line-count";

/** The proposal form, empty for a new proposal or filled from an existing one. */
export type Template = { id: string; name: string; file_name: string };

export function ProposalForm({ p, name, canInvoice, templates = [] }: { p?: Record<string, any>; name?: string; canInvoice?: boolean; templates?: Template[] }) {
  const f: Fin = p?.fin ?? {}, lines: Line[] = p?.lines ?? [], line = (s: string) => lines.find((l) => l.service === s);
  const tsel = p?.template === "custom" && p?.template_id ? `t:${p.template_id}` : p?.template ?? "private";
  return (
    <form action={saveProposal} className="panel" style={{ maxWidth: 920 }}>
      {p && <Hidden values={{ id: p.id }} />}
      {/* Enter in a field saves, rather than triggering "Draft from profile and website" (the first visible button). */}
      <button type="submit" tabIndex={-1} aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1 }}>Save</button>
      <h3 style={{ marginTop: 0 }}>Template</h3>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Field label="Proposal template" help="Government (MDA) is addressed to the Accounting Officer, with procurement terms and the Federal Government circulars on data protection.">
          <select name="template" defaultValue={tsel}>
            {Object.entries(TEMPLATES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            {templates.length > 0 && <optgroup label="Your templates">{templates.map((t) => <option key={t.id} value={`t:${t.id}`}>{t.name}</option>)}</optgroup>}
          </select>
        </Field>
        <Field label="Or upload your own template" help="A past proposal as Word (.docx) or PDF, up to 10 MB. We rewrite it for this client, keeping your structure and wording, and it stays in your templates for next time.">
          <input type="file" name="template_file" accept=".docx,.pdf,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" />
        </Field>
      </div>
      {p?.template === "custom" && (
        <>
          <Field label="Proposal text (from your template)" help={'Edit freely. "# " starts a section heading, "## " a subheading, "- " a bullet; [[FEES]] on its own line is where the fee table from Services and fees goes. Changed the client details, services or fees? Save, then rewrite from the template, or edit the text.'}>
            <textarea name="custom_text" rows={18} defaultValue={p.custom_text ?? ""} style={{ fontFamily: "inherit" }} />
          </Field>
          {p.template_id && <div style={{ marginBottom: 20 }}><button className="btn secondary" name="regenerate" value="1">Rewrite from the template</button> <span className="meta">Replaces the text above.</span></div>}
        </>
      )}

      <h3>Client</h3>
      <Field label="Name of the client" required><input name="client_name" required defaultValue={p?.client_name ?? name ?? ""} /></Field>
      <Field label="Address" required><textarea name="address" rows={2} required defaultValue={p?.address ?? ""} /></Field>
      <Field label="Email address of the client" required><input type="email" name="email" required defaultValue={p?.email ?? ""} /></Field>
      <div className="row">
        <Field label="Addressed to (name)"><input name="contact_name" defaultValue={p?.contact_name ?? ""} /></Field>
        <Field label="Their designation"><input name="contact_title" defaultValue={p?.contact_title ?? ""} placeholder="e.g. Managing Director" /></Field>
        <Field label="Accountable officer (title)" help="Who the DPO reports to"><input name="accountable_title" defaultValue={p?.accountable_title ?? ""} placeholder="e.g. Chief Executive Officer" /></Field>
      </div>
      <div className="row">
        <Field label="Sector" help="Adds the sector's regulation."><select name="sector" defaultValue={p?.sector ?? ""}><option value="">–</option>{PROPOSAL_SECTORS.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Expected GAID tier"><select name="tier" defaultValue={p?.tier ?? "TBC"}>{Object.entries(TIERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Number of staff"><input type="number" name="staff_count" min={0} defaultValue={p?.staff_count ?? ""} style={{ width: 120 }} /></Field>
        <Field label="Data subjects (approx.)" help="Customers, students, patients…"><input type="number" name="subjects_count" min={0} defaultValue={p?.subjects_count ?? ""} style={{ width: 140 }} /></Field>
      </div>
      <Field label="Departments and units, one per line" help="One Data Protection Champion each. Sizes the champion network."><LineCountTextarea name="departments" rows={4} defaultValue={p?.departments ?? ""} placeholder={"Human Resources\nFinance\nICT\nCustomer Service"} noun="department or unit" plural="departments and units" extra="Data Protection Champion" /></Field>

      <h3 id="about-client">About the client <span className="meta" style={{ fontWeight: 400, fontSize: "0.8em" }}>(optional)</span></h3>
      <p className="meta" style={{ marginTop: 0 }}>Add the client&apos;s company profile and website, and we&apos;ll draft an &quot;About the client&quot; section for the proposal from them, and fill in the sector, departments and staff numbers if you left them blank.</p>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <Field label="Company website"><input name="client_website" inputMode="url" defaultValue={p?.client_website ?? ""} placeholder="www.example.com" /></Field>
        <Field label="Company profile" help="PDF, Word (.docx) or text, up to 10 MB. Only its text is kept, for drafting.">
          {p?.profile_name && <span style={{ display: "block", marginBottom: 6 }} className="small">{p.profile_name} <label className="check" style={{ display: "inline-flex" }}><input type="checkbox" name="remove_profile" />Remove</label></span>}
          <input type="file" name="profile" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" />
        </Field>
      </div>
      <Field label={`About ${p?.client_name ?? "the client"}`} help="Appears in the proposal's Executive Summary. Check any drafted text against the client's own material before sending.">
        <textarea name="client_overview" rows={6} maxLength={6000} defaultValue={p?.client_overview ?? ""} placeholder="What the organisation does, who it serves, where it operates, and how it handles personal data." />
      </Field>
      <div style={{ marginBottom: 20 }}><button className="btn secondary" name="draft_overview" value="1">{p?.client_overview ? "Redraft from profile and website" : "Draft from profile and website"}</button></div>

      <h3>Branding</h3>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <Field label="Client primary colour"><input type="color" name="primary_color" defaultValue={p?.primary_color ?? "#0D1F4A"} style={{ width: 80, height: 40 }} /></Field>
        <Field label="Client secondary colour"><input type="color" name="secondary_color" defaultValue={p?.secondary_color ?? "#2A7DE1"} style={{ width: 80, height: 40 }} /></Field>
        <Field label="Client logo (optional)" help="PNG or JPEG under 1 MB. Your firm's logo comes from Firm profile.">
          {p?.logo && <span style={{ display: "block", marginBottom: 6 }}>{/* eslint-disable-next-line @next/next/no-img-element -- stored data URL */}<img src={p.logo} alt="Client logo" style={{ height: 36 }} /> <label className="check" style={{ display: "inline-flex" }}><input type="checkbox" name="remove_logo" />Remove</label></span>}
          <input type="file" name="logo" accept=".png,.jpg,.jpeg,image/png,image/jpeg" />
        </Field>
      </div>

      <h3>Programme</h3>
      <div className="row">
        <Field label="Proposed start date"><input type="date" name="start_on" defaultValue={p?.start_on ?? ""} /></Field>
        <Field label="Duration (months)"><input type="number" name="duration_months" min={1} max={36} defaultValue={p?.duration_months ?? 12} style={{ width: 120 }} /></Field>
        <Field label="DPIAs in scope"><input type="number" name="dpias" min={0} max={100} defaultValue={f.dpias ?? 5} style={{ width: 120 }} /></Field>
        <Field label="Valid for (days)"><input type="number" name="validity_days" min={1} max={365} defaultValue={p?.validity_days ?? 90} style={{ width: 120 }} /></Field>
      </div>

      <h3>Services and fees</h3>
      <div className="tbl-wrap"><table className="register">
        <thead><tr><th>Service</th><th>Detail (optional)</th><th style={{ textAlign: "right" }}>Fee ({COUNTRY.currency.symbol})</th></tr></thead>
        <tbody>{SERVICES.map((s, i) => (
          <tr key={s}>
            <td><label className="check"><input type="checkbox" name={`s${i}`} defaultChecked={!!line(s)} />{s}</label></td>
            <td><input name={`d${i}`} defaultValue={line(s)?.description ?? ""} placeholder="e.g. up to 3 DPIAs" /></td>
            <td style={{ textAlign: "right" }}><input name={`a${i}`} inputMode="decimal" defaultValue={line(s)?.amount ?? ""} placeholder="0.00" style={{ width: 140, textAlign: "right" }} /></td>
          </tr>
        ))}</tbody>
        <ExtraItems initial={(p?.lines ?? []).filter((l: Line) => !(SERVICES as readonly string[]).includes(l.service))} />
        <ProposalTotal vatRate={COUNTRY.vatRate} symbol={COUNTRY.currency.symbol} locale={COUNTRY.locale} />
      </table></div>
      <Field label="Payment terms" help={`Leave blank for the template's standard terms. Private: "${defaultTerms(false)}" Government: certified milestones through the TSA, in line with the Public Procurement Act 2007.`}><input name="payment_terms" defaultValue={p?.payment_terms ?? ""} placeholder="Leave blank for the template's standard terms" /></Field>
      <label className="check" style={{ marginTop: 8 }}><input type="checkbox" name="vat" defaultChecked={p ? Number(p.vat_rate) > 0 : true} />Add VAT ({COUNTRY.vatRate}%)</label>
      <Field label="Additional payment notes"><textarea name="notes" rows={2} defaultValue={p?.notes ?? ""} /></Field>
      <div className="row" style={{ gap: 12 }}><Submit>{p ? "Save proposal" : "Create proposal"}</Submit>{p && canInvoice && <button className="btn secondary" formAction={invoiceFromProposal} formNoValidate>Create invoice</button>}</div>
    </form>
  );
}
