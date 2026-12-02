import Link from "next/link";
import { redirect } from "next/navigation";
import { requireClient, clientBase, audit } from "@/lib/auth";
import { q, one } from "@/lib/db";
import { latestVersion, versionsOf, getVersion, loadCtx, signatureFor } from "@/lib/data";
import { DPIA_STEPS, suggestedRisks, dpiaStep, normalizeDpia, standardRisk, type Risk } from "@/lib/templates";
import { riskLevel } from "@/lib/rules";
import { str, opt, flash } from "@/lib/form";
import { Flash, Field, Hidden, Chip, Seal, Doc, Banner } from "@/components/ui";
import { Submit } from "@/components/client";
import { ReviewBar, AiPanel, Versions } from "@/components/workflow";
import { storeFile, ACCEPT } from "@/lib/files";
import { DPIA_DOCS } from "@/lib/dpia-draft";
import { documentText, dpiaDocuments, analyseDocuments, applyFindings } from "@/lib/dpia-docs";

const scale = [1, 2, 3, 4, 5];

async function saveStep(fd: FormData) {
  "use server";
  const v = await getVersion(str(fd, "id"));
  if (!v || v.parent_type !== "dpia") redirect("/forbidden");
  const { user } = await requireClient(v.client_id, { write: true, portal: true });
  const B = await clientBase(v.client_id);
  const step = str(fd, "step"), back = `${B}/dpias/${v.parent_id}`;
  if (v.status !== "draft") redirect(flash(`${back}?step=${step}`, "This version is locked. Edit creates a new version.", "error"));
  const body = normalizeDpia(v.body);
  if (step === "scoring") {
    // Keep each risk's step-12 details (measures, residual score, owner…) when its scores are re-saved here.
    const prev = body.risks_list ?? [];
    const risks: Risk[] = [];
    for (let i = 0; fd.has(`r${i}_description`); i++) {
      const description = str(fd, `r${i}_description`);
      if (!description) continue;
      const std = standardRisk(description);
      risks.push({ ...(std ? { mitigation: std.mitigation, owner: std.owner } : {}), ...prev[i], description, likelihood: Number(str(fd, `r${i}_l`)) || 1, impact: Number(str(fd, `r${i}_i`)) || 1,
        detail: str(fd, `r${i}_detail`) || undefined, harm: str(fd, `r${i}_harm`) || undefined });
    }
    body.risks_list = risks;
  } else if (step === "measures") {
    // Per-risk mitigation and residual score, plus the general measures text.
    body.risks_list = (body.risks_list ?? []).map((r, i) => ({ ...r, mitigation: str(fd, `r${i}_mitigation`) || undefined,
      residual_likelihood: Number(str(fd, `r${i}_rl`)) || undefined, residual_impact: Number(str(fd, `r${i}_ri`)) || undefined,
      owner: str(fd, `r${i}_owner`) || undefined, target_date: /^\d{4}-\d{2}-\d{2}$/.test(str(fd, `r${i}_due`)) ? str(fd, `r${i}_due`) : undefined,
      accepted: str(fd, `r${i}_accepted`) === "yes" ? "yes" as const : str(fd, `r${i}_accepted`) === "no" ? "no" as const : undefined }));
    body.measures = str(fd, "text");
  } else if (DPIA_STEPS.some((s) => s.key === step)) {
    body[step as Exclude<(typeof DPIA_STEPS)[number]["key"], "scoring">] = str(fd, "text");
  }
  await q("update content_versions set body = $2 where id = $1 and status = 'draft'", [v.id, JSON.stringify(body)]);
  await audit(user, "update", "dpia", v.parent_id, { client_id: v.client_id, details: { step } });
  const i = DPIA_STEPS.findIndex((s) => s.key === step);
  const next = str(fd, "stay") ? step : DPIA_STEPS[Math.min(i + 1, DPIA_STEPS.length - 1)].key;
  redirect(flash(`${back}?step=${next}`, "Saved"));
}

/** Fill every empty text step with its draft from the client's records (the 12-point DPIA guide). Filled steps are kept. */
async function fillAll(fd: FormData) {
  "use server";
  const v = await getVersion(str(fd, "id"));
  if (!v || v.parent_type !== "dpia") redirect("/forbidden");
  const { user } = await requireClient(v.client_id, { write: true, portal: true });
  const B = await clientBase(v.client_id);
  const back = `${B}/dpias/${v.parent_id}`;
  if (v.status !== "draft") redirect(flash(back, "This version is locked. Edit creates a new version.", "error"));
  const ids = (await q("select ropa_entry_id from dpia_ropa where dpia_id = $1", [v.parent_id])).map((r) => r.ropa_entry_id);
  const ctx = await loadCtx(v.client_id, ids);
  const body = normalizeDpia(v.body);
  let filled = 0;
  for (const s of DPIA_STEPS) {
    if (s.key === "scoring") { if (!body.risks_list?.length) { body.risks_list = suggestedRisks(ctx); filled++; } continue; }
    if (!body[s.key]?.trim()) { body[s.key] = dpiaStep(s.key, ctx); filled++; }
  }
  await q("update content_versions set body = $2 where id = $1 and status = 'draft'", [v.id, JSON.stringify(body)]);
  await audit(user, "update", "dpia", v.parent_id, { client_id: v.client_id, details: { filled_steps: filled } });
  redirect(flash(`${back}?step=screening`, filled ? `${filled} empty step${filled > 1 ? "s" : ""} filled from the client's records. Complete the [To be completed] parts and review each step.` : "Every step already has content."));
}

async function setReviewDate(fd: FormData) {
  "use server";
  const d = await one("select id, client_id from dpias where id = $1", [str(fd, "dpia_id")]);
  if (!d) redirect("/forbidden");
  const { user } = await requireClient(d.client_id, { write: true, portal: true });
  const B = await clientBase(d.client_id);
  const back = `${B}/dpias/${d.id}`;
  const year = Number(str(fd, "assessment_year"));
  if (!Number.isInteger(year) || year < 2019 || year > 2100) redirect(flash(back, "Enter the assessment year as four digits, for example 2026.", "error"));
  await q("update dpias set review_date = $2, assessment_year = $3 where id = $1", [d.id, opt(fd, "review_date"), year]);
  await audit(user, "update", "dpia", d.id, { client_id: d.client_id, details: { review_date: opt(fd, "review_date"), assessment_year: year } });
  redirect(flash(back, "Saved. The review date appears on the calendar."));
}

/** Add supporting documents to a DPIA, or change the system name. */
async function saveDocs(fd: FormData) {
  "use server";
  const d = await one("select id, client_id from dpias where id = $1", [str(fd, "dpia_id")]);
  if (!d) redirect("/forbidden");
  const { user, client } = await requireClient(d.client_id, { write: true, portal: true });
  const B = await clientBase(d.client_id);
  const back = `${B}/dpias/${d.id}`;
  await q("update dpias set system_name = $2 where id = $1", [d.id, opt(fd, "system_name")]);
  let n = 0;
  for (const f of fd.getAll("docs")) {
    if (!(f instanceof File) || !f.size) continue;
    const r = await storeFile(user, client as { id: string; firm_id: string }, f, null);
    if ("error" in r) redirect(flash(back, r.error, "error"));
    await q("update files set dpia_id = $2, text_content = $3 where id = $1", [r.id, d.id, (await documentText(f)) || null]); n++;
  }
  await audit(user, "update", "dpia", d.id, { client_id: d.client_id, details: { documents_added: n } });
  if (!n) redirect(flash(back, "Saved."));
  const a = await analyseInto(d.id, user);
  redirect(flash(back, `${n} document${n > 1 ? "s" : ""} uploaded. ${a}`));
}

/** Re-read every document of the DPIA into its current draft (each step's "From the uploaded documents" section). */
async function analyseInto(dpiaId: string, user: Parameters<typeof audit>[0]) {
  const v = (await latestVersion("dpia", dpiaId))!;
  if (v.status !== "draft") return "The current version is locked, so the steps were not updated. Create a new version to analyse them.";
  const docs = await dpiaDocuments(dpiaId);
  const f = analyseDocuments(docs);
  const { body, steps } = applyFindings(normalizeDpia(v.body), f);
  await q("update content_versions set body = $2 where id = $1 and status = 'draft'", [v.id, JSON.stringify(body)]);
  await audit(user, "update", "dpia", dpiaId, { client_id: v.client_id, details: { analysed_documents: docs.length, steps_updated: steps } });
  return `${f.reviewed.length} of ${docs.length} document${docs.length === 1 ? "" : "s"} read; ${steps} step${steps === 1 ? "" : "s"} updated from them${f.unreadable.length ? `. No text could be read from: ${f.unreadable.join(", ")} (scans or images)` : ""}.`;
}

async function analyseDocs(fd: FormData) {
  "use server";
  const d = await one("select id, client_id from dpias where id = $1", [str(fd, "dpia_id")]);
  if (!d) redirect("/forbidden");
  const { user } = await requireClient(d.client_id, { write: true, portal: true });
  const B = await clientBase(d.client_id);
  redirect(flash(`${B}/dpias/${d.id}`, await analyseInto(d.id, user)));
}

export default async function Dpia({ params, searchParams }: { params: Promise<{ clientId: string; dpiaId: string }>; searchParams: Promise<Record<string, string>> }) {
  const { clientId, dpiaId } = await params;
  const sp = await searchParams;
  const { user, client } = await requireClient(clientId, { portal: true });
  const B = await clientBase(clientId);
  const d = await one("select * from dpias where id = $1 and client_id = $2", [/^[0-9a-f-]{36}$/.test(dpiaId) ? dpiaId : null, clientId]);
  if (!d) redirect("/forbidden");
  const latest = (await latestVersion("dpia", d.id))!;
  const picked = sp.v ? await getVersion(sp.v) : undefined;
  const v = picked && picked.parent_id === d.id ? picked : latest;
  const viewingOld = v.id !== latest.id;
  const body = normalizeDpia(v.body);
  // Older links used the 7-step names; send them to the matching step of the 12-point guide.
  const alias: Record<string, string> = { description: "purpose", risks: "risks_cia", mitigations: "measures", residual: "conclusion" };
  const step = DPIA_STEPS.find((s) => s.key === (alias[sp.step] ?? sp.step))?.key ?? "screening";
  const stepIdx = DPIA_STEPS.findIndex((s) => s.key === step);
  const ropa = await q("select r.id, r.purpose, r.state from dpia_ropa dr join ropa_entries r on r.id = dr.ropa_entry_id where dr.dpia_id = $1", [d.id]);
  const editable = v.status === "draft" && !viewingOld && !client.archived_at;
  const back = `${B}/dpias/${d.id}`;
  const sig = v.status === "client_signed_off" ? await signatureFor(v.id) : null;
  const ctx = editable ? await loadCtx(clientId, ropa.map((r) => r.id)) : null;
  const risks = body.risks_list?.length ? body.risks_list : ctx ? suggestedRisks(ctx) : [];
  const stored = step === "scoring" ? undefined : body[step];
  const draftText = stored ?? (ctx && step !== "scoring" ? dpiaStep(step, ctx) : "");
  const emptySteps = DPIA_STEPS.filter((s) => (s.key === "scoring" ? !body.risks_list?.length : !body[s.key]?.trim())).length;
  const h = <Hidden values={{ id: v.id, step }} />;
  const docs = await q("select id, original_name, size_bytes from files where dpia_id = $1 order by created_at", [d.id]);

  return (
    <>
      <nav className="meta" aria-label="Breadcrumb"><Link href={`${B}/dpias`}>DPIAs</Link> / <Link href={`${B}/dpias?year=${d.assessment_year}`}>{d.assessment_year}</Link> / {d.title}</nav>
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <h2 style={{ marginTop: 8 }}>{d.title} <span className="meta" style={{ fontSize: "0.7em" }}>· {d.assessment_year}{d.system_name ? ` · ${d.system_name}` : ""}</span> <Chip status={v.status} ai={v.ai_generated} /></h2>
        <div className="row" style={{ marginTop: 8 }}>
          <a className="btn" href={`/export?kind=dpia-report&id=${d.id}&format=pdf`} target="_blank">Generate DPIA report (PDF)</a>
          <a className="btn secondary" href={`/export?kind=dpia-report&id=${d.id}&format=doc`}>Word</a>
          <a className="btn secondary" href={`/export?kind=dpia-readiness&id=${d.id}&format=pdf`} target="_blank">Generate DPIA Readiness Document</a><a className="btn secondary" href={`/export?kind=dpia-readiness&id=${d.id}&format=doc`}>Readiness (Word)</a>
          <a className="btn secondary" href={`/export?kind=dpia-report&id=${d.id}&format=pdf` + "&cover=only"} target="_blank">Cover letter (PDF)</a><a className="btn secondary" href={`/export?kind=dpia-report&id=${d.id}&format=doc` + "&cover=only"}>Cover letter (Word)</a>
        </div>
      </div>
      <p className="meta">Covers: {ropa.map((r, i) => <span key={r.id}>{i > 0 && ", "}<Link href={B.startsWith("/portal") ? "/portal/ropa" : `${B}/ropa/${r.id}`}>{r.purpose}</Link>{r.state === "archived" && " (archived)"}</span>)}</p>
      <Flash sp={sp} />
      {viewingOld && <Banner>You are viewing version {v.version_no}. <Link href={back}>Go to the current version</Link></Banner>}
      {ropa.some((r) => r.state === "archived") && <Banner kind="warn">A linked processing activity has been archived.</Banner>}
      <Seal v={v} sig={sig} />

      <div className="with-rail">
        <div>
          <ol className="row" style={{ listStyle: "none", padding: 0, gap: 4, marginBottom: 16 }} aria-label="DPIA steps">
            {DPIA_STEPS.map((s, i) => (
              <li key={s.key}><Link href={`${back}?step=${s.key}${viewingOld ? `&v=${v.id}` : ""}`} className={`btn ${s.key === step ? "" : "secondary"}`} aria-current={s.key === step ? "step" : undefined} style={{ minWidth: 0, height: 36, fontSize: 14 }}>{i + 1}. {s.title}</Link></li>
            ))}
          </ol>
          {editable && emptySteps > 0 && (
            <form action={fillAll} className="row" style={{ marginBottom: 12 }}><Hidden values={{ id: v.id }} />
              <Submit className="btn secondary">Fill all {emptySteps} empty steps</Submit>
              <span className="meta">Drafts every empty step from the client&apos;s records, following the DPIA guide. Filled steps are kept.</span>
            </form>
          )}
          <h3 style={{ marginBottom: 4 }}>Step {stepIdx + 1} of {DPIA_STEPS.length}: {DPIA_STEPS[stepIdx].title}</h3>
          <p className="meta" style={{ marginTop: 0 }}>{DPIA_STEPS[stepIdx].guide}</p>

          {step === "scoring" ? (
            <form action={saveStep}>{h}
              <fieldset disabled={!editable}>
                <div className="scroll">
                  <table className="register">
                    <thead><tr><th>Risk</th><th>Description</th><th>Potential harm</th><th>Likelihood (1–5)</th><th>Impact (1–5)</th><th>Score and level</th></tr></thead>
                    <tbody>
                      {[...risks, ...(editable ? [{ description: "", likelihood: 1, impact: 1 }] : [])].map((r, i) => (
                        <tr key={i}>
                          <td><b className="meta">R{i + 1}</b><input name={`r${i}_description`} defaultValue={r.description} aria-label={`Risk ${i + 1}`} placeholder={r.description ? undefined : "Add a risk"} /></td>
                          <td data-label="Description"><textarea name={`r${i}_detail`} rows={2} defaultValue={r.detail ?? ""} aria-label={`Risk ${i + 1} description`} /></td>
                          <td data-label="Potential harm"><textarea name={`r${i}_harm`} rows={2} defaultValue={r.harm ?? ""} aria-label={`Risk ${i + 1} potential harm`} /></td>
                          <td data-label="Likelihood"><select name={`r${i}_l`} defaultValue={r.likelihood} aria-label={`Risk ${i + 1} likelihood`}>{scale.map((n) => <option key={n}>{n}</option>)}</select></td>
                          <td data-label="Impact"><select name={`r${i}_i`} defaultValue={r.impact} aria-label={`Risk ${i + 1} impact`}>{scale.map((n) => <option key={n}>{n}</option>)}</select></td>
                          <td data-label="Score" className="num">{r.description ? `${r.likelihood * r.impact} · ${riskLevel(r.likelihood * r.impact)}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!body.risks_list?.length && editable && <p className="meta">Suggested risks from the linked activities. Edit or clear them, then save.</p>}
                {editable && <div className="row" style={{ marginTop: 12 }}><Submit>Save and continue</Submit><Submit className="btn secondary" name="stay" value="1">Save</Submit></div>}
              </fieldset>
              <details style={{ marginTop: 16 }}>
                <summary>Scoring guide (likelihood × impact)</summary>
                <div style={{ overflowX: "auto" }}><table className="risk-grid" style={{ marginTop: 8 }}>
                  <thead><tr><th>Impact ↓ / Likelihood →</th>{scale.map((l) => <th key={l}>{l}</th>)}</tr></thead>
                  <tbody>{[...scale].reverse().map((i) => <tr key={i}><th>{i}</th>{scale.map((l) => { const s = l * i, lv = riskLevel(s); return <td key={l} className={lv === "Low" ? "" : lv === "Medium" ? "lvl-med" : lv === "High" ? "lvl-high" : "lvl-very"}>{s} {lv}</td>; })}</tr>)}</tbody>
                </table></div>
              </details>
            </form>
          ) : editable ? (
            <form action={saveStep}>{h}
              {step === "measures" && (
                body.risks_list?.length ? (
                  <div style={{ marginBottom: 16, display: "grid", gap: 12 }}>
                    {body.risks_list.map((r, i) => (
                      <div key={i} className="panel" role="group" aria-labelledby={`risk-${i}`} style={{ margin: 0, minWidth: 0 }}>
                        <p id={`risk-${i}`} style={{ fontWeight: 600, margin: "0 0 8px" }}>R{i + 1}. {r.description} <span className="meta" style={{ fontWeight: 400 }}>· score {r.likelihood * r.impact} · {riskLevel(r.likelihood * r.impact)}</span></p>
                        <Field label="Measures to reduce it"><textarea name={`r${i}_mitigation`} rows={3} defaultValue={r.mitigation ?? standardRisk(r.description)?.mitigation ?? ""} style={{ width: "100%", boxSizing: "border-box" }} /></Field>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 10, alignItems: "end" }}>
                          <Field label="Owner"><input name={`r${i}_owner`} defaultValue={r.owner ?? standardRisk(r.description)?.owner ?? ""} style={{ width: "100%", boxSizing: "border-box" }} /></Field>
                          <Field label="Target date"><input type="date" name={`r${i}_due`} defaultValue={r.target_date ?? ""} style={{ width: "100%", boxSizing: "border-box" }} /></Field>
                          <Field label="Residual likelihood"><select name={`r${i}_rl`} defaultValue={r.residual_likelihood ?? ""} style={{ width: "100%" }}><option value="">–</option>{scale.map((n) => <option key={n}>{n}</option>)}</select></Field>
                          <Field label="Residual impact"><select name={`r${i}_ri`} defaultValue={r.residual_impact ?? ""} style={{ width: "100%" }}><option value="">–</option>{scale.map((n) => <option key={n}>{n}</option>)}</select></Field>
                          <Field label="Accepted?"><select name={`r${i}_accepted`} defaultValue={r.accepted ?? ""} style={{ width: "100%" }}><option value="">–</option><option value="yes">Yes</option><option value="no">No</option></select></Field>
                        </div>
                        <p className="meta" style={{ margin: "8px 0 0" }}>Residual score: {r.residual_likelihood && r.residual_impact ? `${r.residual_likelihood * r.residual_impact} · ${riskLevel(r.residual_likelihood * r.residual_impact)}` : "set the residual likelihood and impact"}</p>
                      </div>
                    ))}
                  </div>
                ) : <Banner kind="warn">Save the risks in step 11 first; each one then gets its own measures here.</Banner>
              )}
              {stored === undefined && <p className="meta">Suggested draft from the client&apos;s records. Edit it, then save.</p>}
              <Field label={step === "measures" ? "General technical and organisational measures" : DPIA_STEPS[stepIdx].title} help="Plain text. Start a line with ## for a subheading or - for a bullet.">
                <textarea name="text" className="doc-edit" style={{ minHeight: 320 }} defaultValue={draftText} />
              </Field>
              <div className="row"><Submit>{stepIdx < DPIA_STEPS.length - 1 ? "Save and continue" : "Save"}</Submit><Submit className="btn secondary" name="stay" value="1">Save</Submit></div>
            </form>
          ) : (
            <Doc body={(step === "measures" && body.risks_list?.length ? `## Measures for each risk\n${body.risks_list.map((r) => `- ${r.description}: ${r.mitigation ?? "Not completed."}`).join("\n")}\n\n` : "") + (stored || "Not completed.")} className={v.status === "draft" ? "draft" : ""} />
          )}
        </div>
        <aside>
          {!viewingOld && !client.archived_at && <ReviewBar v={v} user={user} back={back} signoff />}
          {editable && step !== "scoring" && <AiPanel v={v} back={`${back}?step=${step}`} step={step} label="Draft this step with AI" />}
          <section className="panel">
            <h3>System and documents</h3>
            {docs.length ? docs.map((f) => <span key={f.id} className="small" style={{ display: "block" }}><a href={`/files/${f.id}`}>{f.original_name}</a> <span className="meta">({Math.ceil(Number(f.size_bytes) / 1024)} KB)</span></span>) : <p className="meta">No documents uploaded yet.</p>}
            {!client.archived_at && (
              <form action={saveDocs} style={{ marginTop: 8 }}>
                <Hidden values={{ dpia_id: d.id }} />
                <Field label="System name"><input name="system_name" defaultValue={d.system_name ?? ""} placeholder="Input system name" /></Field>
                <Field label="Upload documents" help={`Upload these documents: ${DPIA_DOCS.join("; ")}.`}><input type="file" name="docs" multiple accept={ACCEPT} /></Field>
                <Submit className="btn secondary">Save</Submit>
              </form>
            )}
            {!client.archived_at && docs.length > 0 && (
              <form action={analyseDocs} style={{ marginTop: 8 }}><Hidden values={{ dpia_id: d.id }} />
                <Submit className="btn">Analyse documents and update steps</Submit>
                <p className="meta" style={{ marginTop: 4 }}>Adds a &quot;From the uploaded documents&quot; section to each step it has evidence for. Your own text in each step is kept.</p>
              </form>
            )}
          </section>
          <section className="panel">
            <h3>Year and review</h3>
            <form action={setReviewDate}>
              <Hidden values={{ dpia_id: d.id }} />
              <Field label="Assessment year"><input type="number" name="assessment_year" min={2019} max={2100} required defaultValue={d.assessment_year} disabled={!!client.archived_at} style={{ width: 140 }} /></Field>
              <Field label="Next review"><input type="date" name="review_date" defaultValue={d.review_date ?? ""} disabled={!!client.archived_at} /></Field>
              {!client.archived_at && <Submit className="btn secondary">Save</Submit>}
            </form>
          </section>
          <Versions versions={await versionsOf("dpia", d.id)} current={v.id} base={back} />
        </aside>
      </div>
    </>
  );
}
