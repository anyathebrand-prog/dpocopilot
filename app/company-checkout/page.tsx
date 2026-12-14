import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, home, audit } from "@/lib/auth";
import { one } from "@/lib/db";
import { str, flash } from "@/lib/form";
import { money } from "@/lib/country";
import { fmtDate, todayWAT } from "@/lib/rules";
import { startCheckout, confirmPayment, renewalFee, sizeLabel } from "@/lib/checkout";
import { subState, nextEnd } from "@/lib/subscription-math";
import { signOut } from "@/lib/auth-actions";
import { Banner, Flash } from "@/components/ui";
import { Submit } from "@/components/client";
import "@/components/console.css";
import { INSTALL } from "@/lib/install";

const SELF = "/company-checkout";

/** The signed-in company (a client contact whose organisation has no DPCO yet) and its client record. */
async function company() {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.kind !== "contact" || !u.no_dpco) redirect(home(u));
  const c = (await one(`select c.id, c.firm_id, c.name, c.size, c.checkout_amount, c.quote_requested_at, c.subscription_ends::text as ends,
      exists (select 1 from client_payments p where p.client_id = c.id and p.status = 'paid') as paid from clients c where c.id = $1`, [u.client_id]))!;
  return { u, c };
}

async function pay() {
  "use server";
  const { u, c } = await company();
  const amount = c.paid ? await renewalFee(c) : Number(c.checkout_amount ?? 0);
  if (!amount) redirect(SELF);
  let url: string;
  try { url = await startCheckout({ id: c.id, firm_id: c.firm_id, name: c.name, checkout_amount: amount }, { id: u.id, email: u.email, name: u.name }, SELF); }
  catch (e) { console.error("[paystack]", e); redirect(flash(SELF, "Payment could not be started. Try again shortly.", "error")); }
  await audit(u, "create", "client_payment", c.id, { client_id: c.id, details: { company: true, renewal: !!c.paid } });
  redirect(url);
}

/** A company on its own pays its yearly client fee here (first year, an Extra Large quote, or a renewal). Paystack returns here with ?reference=…. */
export default async function CompanyCheckout({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  let { c } = await company();
  const ref = /^DPOC-[0-9a-f-]{36}$/.test(sp.reference ?? "") ? sp.reference : null;
  const result = ref && (await one("select 1 from client_payments where reference = $1 and client_id = $2", [ref, c.id])) ? await confirmPayment(ref) : null;
  if (result) ({ c } = await company());
  const today = todayWAT(), state = c.ends ? subState(c.ends, today) : null;
  const first = !c.paid, waiting = first && c.checkout_amount == null && !!c.quote_requested_at;
  const amount = first ? Number(c.checkout_amount ?? 0) : await renewalFee(c);
  if (first && !amount && !waiting) redirect("/portal"); // no fee applies
  return (
    <div className="cx" style={{ maxWidth: 640, margin: "48px auto", padding: "0 16px" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static PNG */}
      <img src={INSTALL.logo} alt={INSTALL.name} style={{ height: 36, marginBottom: 24 }} />
      <h1 style={{ marginTop: 0 }}>{first ? "Pay for your compliance portal" : "Your subscription"}</h1>
      <Flash sp={sp} />
      {result === "paid" && <Banner kind="ok">Payment received. {c.name}&apos;s subscription runs to <b>{fmtDate(c.ends)}</b>.</Banner>}
      {result === "failed" && <Banner kind="error">The payment failed. You can try again.</Banner>}
      {result === "pending" && <Banner kind="warn">Paystack hasn&apos;t confirmed the payment yet. Refresh this page in a minute.</Banner>}
      <div className="panel">
        <div className="tbl-wrap"><table className="register"><tbody>
          <tr><td>Company</td><td><b>{c.name}</b></td></tr>
          <tr><td>Size</td><td>{sizeLabel(c.size)}</td></tr>
          {c.ends && <tr><td>{state === "active" ? "Ends on" : "Ended on"}</td><td><b>{fmtDate(c.ends)}</b>{state === "grace" ? " · portal read-only" : state === "locked" ? " · portal paused" : ""}</td></tr>}
          <tr><td>{first ? "Yearly fee" : "Renewal for a year"}</td><td className="num">{waiting ? <b>Waiting for the quote</b> : amount ? <><b>{money(amount)}</b>{!first && <span className="meta"> · runs to {fmtDate(nextEnd(c.ends, today))}</span>}</> : "No fee is set for this size"}</td></tr>
        </tbody></table></div>
        {waiting
          ? <p className="meta" style={{ marginTop: 12 }}>Extra Large organisations (16 departments or more) are priced by quote. We&apos;ve asked the DPO Copilot team and will email you when it&apos;s ready; then pay it here.</p>
          : amount > 0 && <form action={pay} style={{ marginTop: 12 }}><Submit>{first ? "Pay" : "Renew for"} {money(amount)} with Paystack</Submit></form>}
        <p className="meta" style={{ marginTop: 12 }}>When you add your DPCO, the time you&apos;ve paid for carries over; your DPCO renews it after that.</p>
      </div>
      <div className="row" style={{ marginTop: 16, gap: 16 }}>
        {!first && state !== "locked" && <Link href="/portal" className="btn">Go to your portal</Link>}
        <form action={signOut}><button className="btn secondary" type="submit">Sign out</button></form>
      </div>
    </div>
  );
}
