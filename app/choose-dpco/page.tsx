import Link from "next/link";
import { redirect } from "next/navigation";
import { getUser, audit } from "@/lib/auth";
import { q } from "@/lib/db";
import { str, flash } from "@/lib/form";
import { notifyFirm, REVIEWERS, availableDpcos, changeBlock, switchDpco } from "@/lib/solo";
import { Flash, Field, Banner } from "@/components/ui";
import { Submit } from "@/components/client";

/** The signed-in Solo DPO. Approved ones only come here to change DPCO (?change=1), and only while they can. */
async function soloUser(changing = false) {
  const u = await getUser();
  if (!u) redirect("/sign-in");
  if (u.kind !== "firm" || u.plan !== "solo") redirect("/app");
  if (u.dpco_status === "approved" && !changing) redirect("/app");
  return u;
}

/** A DPCO from the list (when changing, other than the current one). */
async function pick(u: { firm_id: string; dpco_firm_id?: string | null }, id: string, changing = false) {
  if (!/^[0-9a-f-]{36}$/.test(id) || (changing && id === u.dpco_firm_id)) return null;
  return (await availableDpcos(u.firm_id)).find((f) => f.id === id) ?? null;
}

async function choose(fd: FormData) {
  "use server";
  const u = await soloUser();
  if (u.dpco_status === "pending") redirect("/choose-dpco");
  const d = await pick(u, str(fd, "dpco_firm_id"));
  if (!d) redirect(flash("/choose-dpco", "Choose a DPCO firm from the list.", "error"));
  // One request at a time; a declined Solo DPO may choose again.
  const set = await q("update firms set dpco_firm_id = $2, dpco_status = 'pending' where id = $1 and (dpco_firm_id is null or dpco_status = 'declined') returning 1", [u.firm_id, d.id]);
  if (!set.length) redirect("/choose-dpco");
  await audit(u, "update", "firm", u.firm_id, { firm_id: u.firm_id, details: { dpco_firm_id: d.id, dpco_status: "pending" } });
  await notifyFirm(d.id, "solo_request", `${u.name} (${u.firm_name}), a Solo DPO, has asked to work under ${d.name}. Approve or decline the request.`, "/app/solo-dpos", REVIEWERS);
  redirect("/choose-dpco");
}

/** Change DPCO: while waiting for approval, or once approved if the DPCO hasn't sent any work yet. */
async function change(fd: FormData) {
  "use server";
  const u = await soloUser(true);
  const back = u.dpco_status === "approved" ? "/choose-dpco?change=1" : "/choose-dpco";
  if (u.dpco_status !== "pending" && u.dpco_status !== "approved") redirect("/choose-dpco");
  const why = await changeBlock(u);
  if (why) redirect(flash("/app/settings/me", why, "error"));
  const d = await pick(u, str(fd, "dpco_firm_id"), true);
  if (!d) redirect(flash(back, "Choose a different DPCO firm from the list.", "error"));
  await switchDpco(u, d);
  redirect(flash("/choose-dpco", `Request sent to ${d.name}. ${u.dpco_name ?? "Your previous DPCO"} has been told you've moved.`));
}

function DpcoSelect({ firms, current }: { firms: { id: string; name: string }[]; current?: string | null }) {
  const others = firms.filter((f) => f.id !== current);
  return (
    <Field label="DPCO firm" required>
      <select name="dpco_firm_id" required defaultValue="">
        <option value="" disabled>{others.length ? "Choose a DPCO firm…" : "No other DPCO firm is available yet"}</option>
        {others.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </Field>
  );
}

/** After a Solo DPO signs in: pick the one DPCO firm registered on DPO Copilot they work under, then wait for its approval. */
export default async function ChooseDpco({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await soloUser(sp.change === "1");
  const firms = await availableDpcos(u.firm_id);

  if (u.dpco_status === "approved") { // ?change=1 from My details
    const why = await changeBlock(u);
    if (why) redirect(flash("/app/settings/me", why, "error"));
    return (
      <main id="main" className="auth" style={{ maxWidth: 520 }}>
        <h1>Change your DPCO</h1>
        <p>You work under <b>{u.dpco_name}</b>. They haven&apos;t given you any work yet, so you can move to another DPCO firm.</p>
        <Banner kind="warn">Until the new DPCO approves you, your workspace is closed. Proposals waiting for {u.dpco_name}&apos;s review go back to draft; approved proposals stay approved.</Banner>
        <Flash sp={sp} />
        <form action={change} className="panel">
          <DpcoSelect firms={firms} current={u.dpco_firm_id} />
          <Submit>Send request to the new DPCO</Submit>
        </form>
        <p className="meta" style={{ marginTop: 16 }}><Link href="/app/settings/me">Keep working under {u.dpco_name}</Link></p>
      </main>
    );
  }

  if (u.dpco_status === "pending") return (
    <main id="main" className="auth" style={{ maxWidth: 520 }}>
      <h1>Waiting for approval</h1>
      <Flash sp={sp} />
      <Banner kind="info">You asked to work under <b>{u.dpco_name}</b>. They have been notified and need to approve you before you can use your workspace. You&apos;ll get an email as soon as they do.</Banner>
      <details className="panel" style={{ marginTop: 16 }} open={!!sp.error}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Choose a different DPCO instead</summary>
        <p className="meta">Your request to {u.dpco_name} is withdrawn and they&apos;re told; the new DPCO approves you instead.</p>
        <form action={change}>
          <DpcoSelect firms={firms} current={u.dpco_firm_id} />
          <Submit className="btn secondary">Change DPCO</Submit>
        </form>
      </details>
    </main>
  );

  return (
    <main id="main" className="auth" style={{ maxWidth: 520 }}>
      <h1>Choose your DPCO</h1>
      {u.dpco_status === "declined" && <Banner kind="warn">{u.dpco_name} declined your request. Choose another DPCO firm.</Banner>}
      <p>As a Solo DPO you work under one DPCO firm registered on DPO Copilot. Choose it to continue; they approve you before you can use your workspace.</p>
      <Flash sp={sp} />
      <form action={choose} className="panel">
        <DpcoSelect firms={firms} current={u.dpco_status === "declined" ? null : u.dpco_firm_id} />
        <Submit>Send request</Submit>
      </form>
    </main>
  );
}
