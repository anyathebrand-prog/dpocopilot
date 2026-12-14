import { redirect } from "next/navigation";
import { requireSecretary, audit, send } from "@/lib/auth";
import { money } from "@/lib/country";
import { sizeLabel } from "@/lib/client-size";
import { q, one } from "@/lib/db";
import { str, flash } from "@/lib/form";
import { fmtDate, todayWAT } from "@/lib/rules";
import { subState, nextEnd } from "@/lib/subscription-math";
import { Flash, Hidden, PageHead, Empty } from "@/components/ui";
import { Submit } from "@/components/client";

const BACK = "/secretary/clients";
const STATE_LABEL = { active: "Active", grace: "Read-only (grace)", locked: "Paused", unpaid: "—" };

/** Secretary renews a client by a year (no payment taken here, e.g. paid outside Paystack), or sets its end date. */
async function renewClient(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const c = await one<{ id: string; firm_id: string; name: string; e: string | null }>("select id, firm_id, name, subscription_ends::text as e from clients where id = $1", [/^[0-9a-f-]{36}$/.test(str(fd, "client_id")) ? str(fd, "client_id") : null]);
  if (!c) redirect(BACK);
  const set = str(fd, "ends");
  if (set && !/^\d{4}-\d{2}-\d{2}$/.test(set)) redirect(flash(BACK, "Enter a valid date.", "error"));
  const end = str(fd, "op") === "renew" ? nextEnd(c.e, todayWAT()) : set || null;
  await q("update clients set subscription_ends = $2 where id = $1", [c.id, end]);
  await audit(u, "update", "client", c.id, { firm_id: c.firm_id, client_id: c.id, details: { subscription_ends: end, by: "secretary" } });
  redirect(flash(BACK, end ? `${c.name}'s subscription now ends on ${fmtDate(end)}.` : `${c.name} has no subscription end date.`));
}

/** Sets (or changes) the quote for an Extra Large client that hasn't paid yet, and emails the DPCO to pay it. */
async function setQuote(fd: FormData) {
  "use server";
  const u = await requireSecretary();
  const c = await one(`select c.id, c.firm_id, c.name, c.created_by from clients c where c.id = $1 and c.quote_requested_at is not null
    and not exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid')`, [/^[0-9a-f-]{36}$/.test(str(fd, "client_id")) ? str(fd, "client_id") : null]);
  if (!c) redirect(BACK);
  const amount = Number(str(fd, "amount").replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) redirect(flash(BACK, "Enter the quote as an amount in naira, more than 0.", "error"));
  const quote = Math.round(amount * 100) / 100;
  await q("update clients set checkout_amount = $2 where id = $1", [c.id, quote]);
  await audit(u, "update", "client", c.id, { firm_id: c.firm_id, client_id: c.id, details: { quote } });
  const company = !!(await one("select 1 from firms where id = $1 and plan = 'company'", [c.firm_id])); // a company on its own pays its own fee
  const to = await q<{ email: string }>(`select distinct u.email from users u where u.status = 'active' and (u.id = $2
    or u.id in (select m.user_id from memberships m where m.firm_id = $1 and m.role = 'firm_admin' and m.status = 'active'))`, [c.firm_id, c.created_by]);
  for (const r of to) await send("email", r.email, "client_quote", `The DPO Copilot fee for ${c.name} (an Extra Large client) is ${money(quote)} a year. Pay it to open the client's workspace; the portal invitations are sent once it's paid.

To review and pay, use the button below: ${process.env.APP_URL ?? "http://localhost:3000"}${company ? "/company-checkout" : `/app/clients/${c.id}/checkout`}`);
  redirect(flash(BACK, `Quote of ${money(quote)} set for ${c.name}. The DPCO has been emailed to pay it.`));
}

/** Every client's subscription across the platform, soonest end first. */
export default async function SecretaryClients({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireSecretary();
  const sp = await searchParams;
  const today = todayWAT();
  const quotes = await q(`select c.id, c.name, c.size, c.departments_count, c.data_subjects_count, c.checkout_amount, c.quote_requested_at, f.name as firm
    from clients c join firms f on f.id = c.firm_id where c.archived_at is null and f.deleted_at is null and c.quote_requested_at is not null
      and not exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid') order by c.checkout_amount nulls first, c.quote_requested_at`);
  const rows = await q<{ id: string; name: string; firm: string; e: string | null }>(`select c.id, c.name, f.name as firm, c.subscription_ends::text as e
    from clients c join firms f on f.id = c.firm_id where c.archived_at is null and f.deleted_at is null order by c.subscription_ends nulls last, f.name, c.name`);
  return (
    <>
      <PageHead title="Client subscriptions" sub="Each client's subscription runs a year from payment. After it ends, their portal is read-only for 7 days, then paused. The DPCO renews through Paystack; you can renew here without a payment." />
      <Flash sp={sp} />
      {quotes.length > 0 && (
        <section aria-labelledby="quotes-h" style={{ marginBottom: 32 }}>
          <h2 id="quotes-h" style={{ marginTop: 0 }}>Quote requests</h2>
          <p className="meta">Extra Large clients (16 departments and above) are priced by quote. Set the yearly fee; the DPCO is emailed to pay it, and the client&apos;s portal opens after payment. You can change a quote until it&apos;s paid.</p>
          <div className="tbl-wrap"><table className="register">
            <thead><tr><th>Client</th><th>DPCO</th><th>Size</th><th>Asked</th><th>Quote (naira a year)</th></tr></thead>
            <tbody>{quotes.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td data-label="DPCO">{r.firm}</td>
                <td data-label="Size">{r.departments_count ?? "?"} departments{r.data_subjects_count != null && <span className="meta"> · {Number(r.data_subjects_count).toLocaleString("en-NG")} data subjects</span>}<div className="meta">{sizeLabel(r.size)}</div></td>
                <td data-label="Asked">{fmtDate(new Date(r.quote_requested_at).toISOString().slice(0, 10))}</td>
                <td data-label="Quote">
                  <form action={setQuote} className="row">
                    <Hidden values={{ client_id: r.id }} />
                    <input name="amount" inputMode="decimal" required defaultValue={r.checkout_amount ? String(Number(r.checkout_amount)) : ""} placeholder="e.g. 3500000" aria-label={`Quote for ${r.name}`} style={{ width: 160 }} />
                    <Submit className="btn secondary">{r.checkout_amount ? "Change quote" : "Set quote"}</Submit>
                  </form>
                  {r.checkout_amount && <div className="meta">Sent: {money(Number(r.checkout_amount))}, waiting for payment</div>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {rows.length === 0 ? <Empty><p>No clients yet.</p></Empty> : (
        <div className="tbl-wrap"><table className="register">
          <thead><tr><th>Client</th><th>DPCO</th><th>Status</th><th>Ends</th><th>Renew</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td data-label="DPCO">{r.firm}</td>
              <td data-label="Status">{r.e ? STATE_LABEL[subState(r.e, today)] : <span className="meta">No subscription</span>}</td>
              <td data-label="Ends">
                <form action={renewClient} className="row">
                  <Hidden values={{ client_id: r.id }} />
                  <input type="date" name="ends" defaultValue={r.e ?? ""} aria-label={`Subscription end for ${r.name}`} style={{ width: "auto" }} />
                  <Submit className="btn secondary">Save</Submit>
                </form>
              </td>
              <td data-label="Renew">
                <form action={renewClient}><Hidden values={{ client_id: r.id, op: "renew" }} /><Submit className="btn secondary">Renew 1 year</Submit></form>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  );
}
