import { redirect } from "next/navigation";
import { requireFirmRole } from "@/lib/auth";
import { str, flash } from "@/lib/form";
import { fmtDate, fmtWAT } from "@/lib/rules";
import { sizeLabel } from "@/lib/client-size";
import { requestsFor, acceptRequest, declineRequest } from "@/lib/dpco-requests";
import { Hidden } from "@/components/ui";
import { Submit, Confirm } from "@/components/client";

async function accept(fd: FormData) {
  "use server";
  const u = await requireFirmRole("firm_admin", "lead_consultant");
  if (u.plan !== "firm") redirect("/app");
  const r = await acceptRequest(u, str(fd, "request_id"));
  redirect(r ? flash(`/app/clients/${r.clientId}`, `${r.name} is now your client, with everything it had recorded. You're assigned to it.`) : flash("/app", "That request is no longer open.", "error"));
}

async function decline(fd: FormData) {
  "use server";
  const u = await requireFirmRole("firm_admin", "lead_consultant");
  const ok = await declineRequest(u, str(fd, "request_id"));
  redirect(flash("/app", ok ? "Request declined. The company has been told." : "That request is no longer open.", ok ? undefined : "error"));
}

/** Companies that signed up on their own and asked this DPCO to look after their compliance (Firm Admin and Lead Consultant). */
export async function DpcoRequests({ firmId }: { firmId: string }) {
  const rows = await requestsFor(firmId);
  if (!rows.length) return null;
  return (
    <section className="panel" aria-labelledby="dpco-req-h" style={{ marginBottom: 24 }}>
      <h2 id="dpco-req-h" style={{ marginTop: 0 }}>Companies asking you to be their DPCO ({rows.length})</h2>
      {rows.map((r) => (
        <div key={r.id} className="spread" style={{ gap: 16, flexWrap: "wrap", padding: "12px 0", borderTop: "1px solid var(--line, #e5e7eb)" }}>
          <div>
            <b>{r.name}</b>{r.sector && <span className="meta"> · {r.sector}</span>}
            <div className="meta">{sizeLabel(r.size)}{r.departments_count != null && `, ${r.departments_count} departments`}{r.data_subjects_count != null && `, about ${Number(r.data_subjects_count).toLocaleString("en-NG")} data subjects`}{r.website && <> · {r.website}</>}</div>
            <div className="meta">Asked by {r.asked_by} ({r.asked_email}) on {fmtWAT(r.created_at)}. {r.ends ? `Paid to ${fmtDate(r.ends)}; you renew it after that.` : "No subscription paid yet."}</div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <form action={accept}><Hidden values={{ request_id: r.id }} /><Submit>Accept</Submit></form>
            <Confirm action={decline} label="Decline" title={`Decline ${r.name}?`} body={`${r.name} is told by email and can ask another DPCO.`} danger={false}>
              <Hidden values={{ request_id: r.id }} />
            </Confirm>
          </div>
        </div>
      ))}
    </section>
  );
}
