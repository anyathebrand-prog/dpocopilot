import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireFirmRole, requireFirmPlan, requireClient, audit } from "@/lib/auth";
import { q, one, tx } from "@/lib/db";
import { validateImport, IMPORT_TYPES, type ImportType, type Row } from "@/lib/importer";
import { insertClient } from "@/lib/clients";
import { feeFor, quoteNeeded, requestQuote, startCheckout, sizeLabel } from "@/lib/checkout";
import { checkClientWebsite } from "@/lib/site-check";
import { money } from "@/lib/country";
import { str, flash } from "@/lib/form";
import { Flash, Field, Hidden, PageHead, Banner } from "@/components/ui";
import { Submit } from "@/components/client";

async function upload(fd: FormData) {
  "use server";
  await requireFirmPlan("Spreadsheet import");
  const u = await requireFirmRole("firm_admin");
  const type = str(fd, "type") as ImportType;
  if (!IMPORT_TYPES[type]) redirect(flash("/app/import", "Choose what you are importing.", "error"));
  let clientId: string | null = null;
  if (type === "ropa_entries") clientId = (await requireClient(str(fd, "client_id"), { write: true })).client.id;
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) redirect(flash(`/app/import?type=${type}`, "Choose a CSV file.", "error"));
  if (!/\.csv$/i.test(file.name)) redirect(flash(`/app/import?type=${type}`, "Upload a .csv file. In Excel, use File > Save As > CSV.", "error"));
  if (file.size > 5 * 1024 * 1024) redirect(flash(`/app/import?type=${type}`, "The file is larger than 5 MB.", "error"));
  const names = (await q("select name from clients where firm_id = $1", [u.firm_id])).map((r) => r.name);
  const { error, rows } = validateImport(type, await file.text(), type === "clients_contacts" ? names : []);
  if (error) redirect(flash(`/app/import?type=${type}`, error, "error"));
  const job = await one("insert into import_jobs (firm_id, client_id, import_type, rows, created_by) values ($1,$2,$3,$4,$5) returning id", [u.firm_id, clientId, type, JSON.stringify(rows), u.id]);
  redirect(`/app/import?job=${job!.id}`);
}

/** Nothing is saved until confirm; then every valid row is created in one transaction and logged as imported (FR17.2–17.3). */
async function confirm(fd: FormData) {
  "use server";
  await requireFirmPlan("Spreadsheet import");
  const u = await requireFirmRole("firm_admin");
  const job = await one("select * from import_jobs where id = $1 and firm_id = $2 and status = 'ready'", [str(fd, "job_id"), u.firm_id]);
  if (!job) redirect(flash("/app/import", "This import has already been completed or cancelled.", "error"));
  if (str(fd, "op") === "cancel") {
    await q("update import_jobs set status = 'cancelled', rows = '[]' where id = $1", [job.id]);
    redirect(flash("/app/import", "Import cancelled. Nothing was saved."));
  }
  if (job.client_id) await requireClient(job.client_id, { write: true });
  const op = str(fd, "op"); // confirm (no fees), pay (import, then pay to start onboarding) or save (import, pay later)
  const rows = (job.rows as Row[]).filter((r) => !r.errors.length);
  // As on Add client: a client with a fee (or a quote, for Extra Large) is held until it's paid; its portal invitations go out after payment.
  const fees = new Map<string, number>();
  for (const r of rows) { const z = String(r.data.size ?? ""); if (!fees.has(z)) fees.set(z, await feeFor(z)); }
  let contacts = 0;
  const made: { id: string; name: string; fee: number; quote: boolean; website: string | null }[] = [];
  await tx(async (t) => {
    for (const r of rows) {
      const d = r.data as Record<string, any>;
      if (job.import_type === "clients_contacts") {
        const id = await insertClient(t, u.firm_id, u.id, { name: d.name, sector: d.sector, size: d.size });
        const fee = fees.get(String(d.size ?? "")) ?? 0, quote = quoteNeeded(d.size);
        await t.query("update clients set departments_count = $2, data_subjects_count = $3, website = $4, checkout_amount = $5, quote_requested_at = $6 where id = $1",
          [id, d.departments ?? null, d.data_subjects ?? null, d.website ?? null, fee || null, quote ? new Date() : null]);
        made.push({ id, name: d.name, fee, quote, website: d.website ?? null });
        await audit(u, "import", "client", id, { client_id: id, details: { row: r.n } }, t);
        if (d.contact_email) {
          await t.query("insert into client_contacts (firm_id, client_id, name, email) values ($1,$2,$3,$4)", [u.firm_id, id, d.contact_name ?? d.contact_email, d.contact_email]);
          contacts++;
        }
      } else {
        const e = await t.query<{ id: string }>(`insert into ropa_entries (firm_id, client_id, state, purpose, lawful_basis, data_subjects, data_categories, recipients, retention_period, security_measures, system_owner, has_transfer, transfer_safeguard, involves_sensitive, is_high_risk, source)
          values ($1,$2,'active',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,'import') returning id`,
          [u.firm_id, job.client_id, d.purpose, d.lawful_basis, d.data_subjects, d.data_categories, d.recipients, d.retention_period, d.security_measures, d.system_owner, d.has_transfer, d.transfer_safeguard, d.involves_sensitive]);
        await audit(u, "import", "ropa_entry", e.rows[0].id, { client_id: job.client_id, details: { row: r.n } }, t);
      }
    }
    await t.query("update import_jobs set status = 'completed', rows = '[]' where id = $1", [job.id]);
  });
  const sites = made.filter((m) => m.website);
  if (sites.length) after(async () => { for (const m of sites) await checkClientWebsite(m.id).catch((e) => console.error("[website-check]", e)); }); // results show on each client's overview
  for (const m of made.filter((m) => m.quote)) await requestQuote(m.id);
  const held = made.filter((m) => m.fee || m.quote), s = (n: number) => (n === 1 ? "" : "s");
  if (!held.length) // Contacts of clients with no fee are created but not invited automatically; invite them from each client's settings when ready.
    redirect(flash(job.client_id ? `/app/clients/${job.client_id}/ropa?tab=active` : "/app", `Imported ${rows.length} record${s(rows.length)}.${contacts ? ` ${contacts} contacts added: invite them from each client's settings.` : ""}`));
  const toPay = held.filter((m) => m.fee);
  if (op === "pay" && toPay.length === 1 && held.length === 1) { // one client: straight to Paystack, back to its checkout page
    let url: string | null = null;
    try { url = await startCheckout({ id: toPay[0].id, firm_id: u.firm_id, name: toPay[0].name, checkout_amount: toPay[0].fee }, { id: u.id, email: u.email, name: u.name }); } catch (e) { console.error("[paystack]", e); }
    redirect(url ?? flash(`/app/clients/${toPay[0].id}/checkout`, "Payment could not be started. Try again.", "error"));
  }
  const msg = `Imported ${made.length} client${s(made.length)}. ${held.length === made.length ? "Each one" : `${held.length} of them`} starts once it's paid; their contacts are invited to the portal after payment.`;
  redirect(flash(op === "pay" ? "/app/import?pay=1" : "/app", op === "pay" ? msg : `${msg} Pay for them any time under Import → Pay for clients, or from each client.`));
}

/** Pay for one client waiting for payment, from the Pay for clients list. Paystack returns to the client's checkout page. */
async function payFor(fd: FormData) {
  "use server";
  const { user, client } = await requireClient(str(fd, "client_id"), { write: true, unpaid: true });
  if (!client.unpaid || client.checkout_amount == null) redirect(`/app/clients/${client.id}/checkout`);
  let url: string;
  try { url = await startCheckout(client as any, { id: user.id, email: user.email, name: user.name }); }
  catch (e) { console.error("[paystack]", e); redirect(flash("/app/import?pay=1", "Payment could not be started. Try again shortly.", "error")); }
  await audit(user, "create", "client_payment", client.id, { client_id: client.id });
  redirect(url);
}

export default async function Import({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireFirmPlan("Spreadsheet import");
  const u = await requireFirmRole("firm_admin");
  const sp = await searchParams;
  const job = sp.job ? await one("select * from import_jobs where id = $1 and firm_id = $2 and status = 'ready'", [sp.job, u.firm_id]) : null;
  const clients = await q("select id, name from clients where firm_id = $1 and archived_at is null order by name", [u.firm_id]);

  if (sp.pay) { // clients imported (or added) and saved without paying
    const due = await q(`select c.id, c.name, c.size, c.checkout_amount from clients c where c.firm_id = $1 and c.archived_at is null
        and (c.checkout_amount is not null or c.quote_requested_at is not null) and not exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid') order by c.created_at, c.name`, [u.firm_id]);
    const total = due.reduce((n, c) => n + Number(c.checkout_amount ?? 0), 0);
    return (
      <>
        <PageHead title="Pay for clients" sub="Each client starts once it's paid: then you can begin its onboarding, and its contacts are invited to the portal." />
        <Flash sp={sp} />
        {!due.length ? <Banner kind="ok">Every client is paid for. <Link href="/app">Back to clients</Link></Banner> : (
          <>
            <div className="scroll" data-vic="import-pay">
              <table className="register">
                <thead><tr><th>Client</th><th>Size</th><th className="num">Fee</th><th /></tr></thead>
                <tbody>{due.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td data-label="Size">{sizeLabel(c.size)}</td>
                    <td data-label="Fee" className="num">{c.checkout_amount == null ? "Waiting for the quote" : money(Number(c.checkout_amount))}</td>
                    <td>{c.checkout_amount != null && <form action={payFor}><Hidden values={{ client_id: c.id }} /><Submit className="btn">Pay {money(Number(c.checkout_amount))}</Submit></form>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <p className="meta">{due.length} client{due.length === 1 ? "" : "s"} waiting{total ? <>, <b>{money(total)}</b> in all</> : ""}. Each payment opens Paystack and brings you back to that client. Extra Large clients are priced by quote: you&apos;ll get an email when it&apos;s ready.</p>
            <p><Link className="btn secondary" href="/app">Pay later</Link></p>
          </>
        )}
      </>
    );
  }

  if (job) {
    const rows = [...(job.rows as Row[])].sort((a, b) => b.errors.length - a.errors.length || a.n - b.n);
    const bad = rows.filter((r) => r.errors.length).length;
    const clientsJob = job.import_type === "clients_contacts";
    const cols: string[] = clientsJob ? ["name", "number_of_departments", "contact_email"] : IMPORT_TYPES[job.import_type as ImportType].columns.slice(0, 4);
    const key = (c: string) => (c === "transfer_outside_nigeria" ? "has_transfer" : c === "number_of_departments" ? "departments" : c);
    // What each valid client costs to start, as on Add client (no fee while payments are off).
    const fees = new Map<string, number>();
    if (clientsJob) for (const r of rows) { const z = String(r.data.size ?? ""); if (!fees.has(z)) fees.set(z, await feeFor(z)); }
    const feeOf = (r: Row) => (quoteNeeded(String(r.data.size ?? "")) ? null : fees.get(String(r.data.size ?? "")) ?? 0);
    const valid = rows.filter((r) => !r.errors.length);
    const total = valid.reduce((n, r) => n + (feeOf(r) ?? 0), 0), quotes = valid.filter((r) => feeOf(r) === null).length;
    const paying = clientsJob && (total > 0 || quotes > 0);
    return (
      <>
        <PageHead title="Check your import" sub={`Step 5 of 7 · ${IMPORT_TYPES[job.import_type as ImportType].label}`} />
        {bad > 0 ? <Banner kind="warn">{bad} row{bad > 1 ? "s have" : " has"} problems and will be skipped. Fix them in your file and upload again, or import the valid rows now.</Banner>
          : <Banner kind="ok">All {rows.length} rows are valid.</Banner>}
        <div className="scroll">
          <table className="register">
            <thead><tr><th className="num">Row</th>{cols.map((c) => <th key={c}>{c.replace(/_/g, " ")}</th>)}{clientsJob && <><th>Size</th><th className="num">Fee</th></>}<th>Problems</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.n} className={r.errors.length ? "selected" : ""}>
                <td className="num">{r.n}</td>
                {cols.map((c) => <td key={c} data-label={c}>{String(r.data[key(c)] ?? "")}</td>)}
                {clientsJob && <><td data-label="Size">{r.data.size ? sizeLabel(String(r.data.size)) : ""}</td><td data-label="Fee" className="num">{r.errors.length ? "" : feeOf(r) === null ? "By quote" : feeOf(r) ? money(feeOf(r)!) : "None"}</td></>}
                <td data-label="Problems" style={{ color: r.errors.length ? "var(--red-700)" : undefined }}>{r.errors.join(" ") || "None"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {paying && bad < rows.length && <p className="meta" style={{ marginTop: 12 }}>{total ? <>To start {valid.length - quotes === 1 ? "this client" : "these clients"}: <b>{money(total)}</b>. </> : ""}{quotes ? `${quotes} Extra Large client${quotes === 1 ? " is" : "s are"} priced by quote; we'll ask the DPO Copilot team. ` : ""}Pay now to begin onboarding, or save the clients and pay later. Their contacts are invited to the portal once each client is paid.</p>}
        <form action={confirm} className="row" style={{ marginTop: 16 }} data-vic="import-confirm">
          <Hidden values={{ job_id: job.id }} />
          {paying ? <>
            <Submit name="op" value="pay" disabled={bad === rows.length}>Import and pay</Submit>
            <Submit className="btn secondary" name="op" value="save" disabled={bad === rows.length}>Save without paying</Submit>
          </> : <Submit name="op" value="confirm" disabled={bad === rows.length}>Import {rows.length - bad} valid row{rows.length - bad === 1 ? "" : "s"}</Submit>}
          <Submit className="btn secondary" name="op" value="cancel">Cancel import</Submit>
        </form>
        {bad === rows.length && <p className="why">No valid rows to import.</p>}
      </>
    );
  }

  const type = (IMPORT_TYPES[sp.type as ImportType] ? sp.type : "clients_contacts") as ImportType;
  const template = "data:text/csv;charset=utf-8," + encodeURIComponent(IMPORT_TYPES[type].columns.join(",") + "\n");
  return (
    <>
      <PageHead title="Import existing records" sub="Bring in clients or RoPA registers from spreadsheets. Nothing is saved until you confirm." />
      <Flash sp={sp} />
      <ol style={{ maxWidth: 640, paddingLeft: 20 }} data-vic="import-steps">
        <li><form className="row" style={{ alignItems: "flex-end" }}><Field label="What are you importing?"><select name="type" defaultValue={type}>{Object.entries(IMPORT_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field><div style={{ marginBottom: 20 }}><button className="btn secondary">Choose</button></div></form></li>
        <li style={{ marginBottom: 16 }}><a href={template} download={`dpo-copilot-${type}-template.csv`}>Download the {IMPORT_TYPES[type].label.toLowerCase()} template (CSV)</a> and copy your data into it. Keep the header row.</li>
        <li>
          <form action={upload}>
            <Hidden values={{ type }} />
            {type === "ropa_entries" && (
              <Field label="Client" required><select name="client_id" required defaultValue=""><option value="" disabled>Choose…</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            )}
            <Field label="CSV file" help="Excel users: File > Save As > CSV (UTF-8)." required><input type="file" name="file" accept=".csv,text/csv" required /></Field>
            <Submit>Upload and check</Submit>
          </form>
        </li>
      </ol>
      {type === "clients_contacts" && <p className="meta" style={{ maxWidth: 640 }}>Number of departments (or units) sets each client&apos;s size and fee, as on Add client. Number of data subjects, website and contact are optional. Clients you save without paying are listed under <Link href="/app/import?pay=1">Pay for clients</Link>.</p>}
      <p className="meta">Importing past DPIAs, policies and evidence files is not available yet. <Link href="/app">Back to clients</Link></p>
    </>
  );
}
