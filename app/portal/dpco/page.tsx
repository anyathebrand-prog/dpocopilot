import { redirect } from "next/navigation";
import { requireContact } from "@/lib/auth";
import { one } from "@/lib/db";
import { str, flash } from "@/lib/form";
import { fmtDate, fmtWAT } from "@/lib/rules";
import { availableDpcos } from "@/lib/solo";
import { openRequest, lastAnswer, askDpco, inviteDpco, cancelRequest } from "@/lib/dpco-requests";
import { Banner, Field, Flash, Hidden, PageHead } from "@/components/ui";
import { Submit, Confirm } from "@/components/client";

const SELF = "/portal/dpco";

async function company() {
  const u = await requireContact();
  if (!u.no_dpco) redirect("/portal");
  return u;
}

async function choose(fd: FormData) {
  "use server";
  const u = await company();
  if (await openRequest(u.client_id!)) redirect(SELF);
  const id = str(fd, "dpco_firm_id");
  const d = (await availableDpcos(u.firm_id)).find((f) => f.id === id);
  if (!d) redirect(flash(SELF, "Choose a DPCO from the list.", "error"));
  await askDpco(u, d);
  redirect(flash(SELF, `Request sent to ${d.name}. We'll email you when they answer.`));
}

async function invite(fd: FormData) {
  "use server";
  const u = await company();
  if (await openRequest(u.client_id!)) redirect(SELF);
  const name = str(fd, "dpco_name").slice(0, 200), email = str(fd, "dpco_email").toLowerCase();
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) redirect(flash(SELF, "Enter the DPCO's name and a valid email address.", "error"));
  if (email === u.email.toLowerCase()) redirect(flash(SELF, "Enter your DPCO's email address, not your own.", "error"));
  const found = await inviteDpco(u, name, email);
  redirect(flash(SELF, found ? `${email} is already on DPO Copilot with ${found}, so we've sent the request to ${found}.` : `Invitation emailed to ${email}. The request waits for ${name} to create their firm workspace with that address and accept it.`));
}

async function cancel(fd: FormData) {
  "use server";
  const u = await company();
  await cancelRequest(u, str(fd, "request_id"));
  redirect(flash(SELF, "Request cancelled. You can ask another DPCO."));
}

/** A company on its own adds its DPCO: pick one on DPO Copilot, or invite one by email. The DPCO accepts from its dashboard. */
export default async function AddDpco({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await company();
  const sp = await searchParams;
  const open = await openRequest(u.client_id!), last = open ? null : await lastAnswer(u.client_id!);
  const dpcos = open ? [] : await availableDpcos(u.firm_id);
  const ends = (await one<{ e: string | null }>("select subscription_ends::text as e from clients where id = $1", [u.client_id]))?.e;
  return (
    <>
      <PageHead title="Add your DPCO" sub="A DPCO (Data Protection Compliance Organisation) licensed by the NDPC can prepare your documents and assessments, run your audit and file your Compliance Audit Return. When your DPCO accepts, everything you've recorded here goes to them and you keep using this portal." />
      <Flash sp={sp} />
      {open ? (
        <section className="panel" style={{ maxWidth: 640 }}>
          <h2 style={{ marginTop: 0 }}>Waiting for {open.dpco_name ?? open.invite_name}</h2>
          <p>{open.dpco_firm_id
            ? <>You asked <b>{open.dpco_name}</b> on {fmtWAT(open.created_at)}. We&apos;ll email you when they accept or decline.</>
            : <>You invited <b>{open.invite_name}</b> ({open.invite_email}) on {fmtWAT(open.created_at)}. The request waits for them to create their firm workspace with that email address and accept it.</>}</p>
          <Confirm action={cancel} label="Cancel request" title="Cancel this request?" body="You can then ask another DPCO." danger={false}>
            <Hidden values={{ request_id: open.id }} />
          </Confirm>
        </section>
      ) : (
        <>
          {last?.status === "declined" && <Banner kind="warn">{last.dpco_name} declined your request on {fmtWAT(last.decided_at)}. You can ask another DPCO.</Banner>}
          <div className="sec-panels" style={{ alignItems: "start" }}>
            <form action={choose} className="panel">
              <h2 style={{ marginTop: 0 }}>Choose a DPCO on DPO Copilot</h2>
              {dpcos.length ? <>
                <Field label="DPCO"><select name="dpco_firm_id" required defaultValue=""><option value="" disabled>Choose…</option>{dpcos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
                <Submit>Send request</Submit>
              </> : <p className="meta">No DPCO is taking new clients here right now. Invite yours by email instead.</p>}
            </form>
            <form action={invite} className="panel" style={{ marginTop: 0 }}>
              <h2 style={{ marginTop: 0 }}>Or invite your DPCO by email</h2>
              <Field label="DPCO's name"><input name="dpco_name" required autoComplete="off" /></Field>
              <Field label="Their email address"><input type="email" name="dpco_email" required autoComplete="off" /></Field>
              <Submit className="btn secondary">Send invitation</Submit>
            </form>
          </div>
        </>
      )}
      <p className="meta" style={{ marginTop: 24 }}>{ends ? <>Your subscription runs to {fmtDate(ends)}; that time carries over to your DPCO, who renews it after that.</> : "Your subscription carries over to your DPCO, who renews it after that."}</p>
    </>
  );
}
