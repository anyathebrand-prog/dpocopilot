// The website privacy check panel: a green tick, red cross or amber "?" for each of the three checks, with what was found.
// Used on the client overview (workspace), the client portal home and the DPCO's firm profile.
import { Check, X, CircleHelp } from "lucide-react";
import { CHECKS, VERDICT_LABEL, type WebsiteCheck } from "@/lib/site-privacy";
import { fmtWAT } from "@/lib/rules";
import { Submit } from "@/components/client";

const ICON = { pass: Check, fail: X, unsure: CircleHelp };

export function WebsiteCheckPanel({ check, website, action, hidden, editable = true, who = "this website" }: {
  check: WebsiteCheck | null; website: string | null; action: (fd: FormData) => Promise<void>;
  hidden: Record<string, string>; editable?: boolean; who?: string;
}) {
  return (
    <section className="panel wscheck" aria-label="Website privacy check">
      <div className="spread">
        <h3 style={{ margin: 0 }}>Website privacy check</h3>
        {check && !check.error && <span className="meta">Checked {fmtWAT(check.checked_at)}</span>}
      </div>
      <p className="meta" style={{ margin: "4px 0 12px" }}>Checks {who} for a cookie Accept and Reject choice (GAID Art. 19), consent screens that aren&apos;t pre-ticked, bundled or hidden (NDPA s.26) and a clear, accurate privacy notice before sign-up (NDPA s.27).</p>
      <form action={action} className="row" style={{ alignItems: "flex-end", marginBottom: 12 }}>
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {editable
          ? <label style={{ flex: "1 1 260px" }}><span className="sr-only">Website</span><input name="website" defaultValue={website ?? ""} placeholder="example.com" inputMode="url" autoComplete="url" /></label>
          : <span style={{ flex: "1 1 260px" }}>{website ? <b>{website}</b> : <span className="meta">No website on the firm profile yet. Add it above.</span>}</span>}
        <Submit className="btn secondary" disabled={!editable && !website}>{check ? "Check again" : editable ? "Save and check" : "Check website"}</Submit>
      </form>
      {website && !check && <p className="meta">Not checked yet. Select {editable ? "Save and check" : "Check website"}; it takes a few seconds.</p>}
      {check?.error && <p className="ws-error" role="alert">Couldn&apos;t check {check.url}: {check.error}</p>}
      {check && !check.error && (
        <>
          <ul className="ws-list">
            {check.items.map((i) => {
              const Icon = ICON[i.verdict];
              return (
                <li key={i.key} className={`ws-${i.verdict}`}>
                  <span className="ws-mark" aria-hidden><Icon size={16} strokeWidth={3} /></span>
                  <div>
                    <div><b>{CHECKS[i.key].title}</b> <span className="meta">({CHECKS[i.key].law})</span> <span className="ws-verdict">{VERDICT_LABEL[i.verdict]}</span></div>
                    <div>{i.summary}</div>
                    {i.notes.length > 0 && <ul className="ws-notes">{i.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="caption" style={{ margin: "12px 0 0" }}>An automatic check of {check.pages.length} public page{check.pages.length === 1 ? "" : "s"} of {check.url}. A banner or form drawn by script after the page loads can&apos;t be seen, so anything marked &ldquo;Check by hand&rdquo; needs a look in a browser.</p>
        </>
      )}
    </section>
  );
}
