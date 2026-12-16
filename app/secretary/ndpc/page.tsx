import Link from "next/link";
import { redirect } from "next/navigation";
import { q } from "@/lib/db";
import { requireSecretary, audit } from "@/lib/auth";
import { flash } from "@/lib/form";
import { checkNdpcUpdates } from "@/lib/ndpc-updates";
import { draftFromNdpc } from "@/lib/blog";
import { fmtWAT } from "@/lib/rules";
import { COUNTRY } from "@/lib/country";
import { Flash, Hidden, PageHead, Empty } from "@/components/ui";
import { Submit } from "@/components/client";

const SELF = "/secretary/ndpc";
const day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: COUNTRY.timeZone }).format(new Date(d));

async function checkNow() {
  "use server";
  const u = await requireSecretary();
  const r = await checkNdpcUpdates();
  await audit(u, "check", "ndpc_updates", null, { firm_id: null, details: r });
  if ("error" in r) redirect(flash(SELF, `NDPC's website couldn't be reached (${r.error}). Try again later.`, "error"));
  redirect(flash(SELF, r.first ? `Connected to NDPC's website: ${r.added} recent items listed. From now on you'll be emailed when NDPC posts something new.`
    : r.added ? `${r.added} new item${r.added === 1 ? "" : "s"} from NDPC. ${r.emailed ? "Emailed to you." : ""}` : "Nothing new on NDPC's website since the last check."));
}

export default async function NdpcUpdates({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const show = sp.show === "news" || sp.show === "document" ? sp.show : "all";
  const rows = await q(`select n.*, b.status as post_status from ndpc_updates n left join blog_posts b on b.id = n.blog_post_id order by n.published_at desc limit 200`);
  const last = rows.reduce<string | null>((m, r) => (!m || r.found_at > m ? r.found_at : m), null);
  const list = rows.filter((r) => show === "all" || r.kind === show);
  const n = (k: string) => rows.filter((r) => r.kind === k).length;
  const tab = (k: string, label: string) => <Link href={k === "all" ? SELF : `${SELF}?show=${k}`} className={`sec-tab${show === k ? " on" : ""}`} aria-current={show === k ? "page" : undefined}>{label}</Link>;
  return (
    <>
      <PageHead title="NDPC updates" sub="News and documents from NDPC's website (ndpc.gov.ng). We check every morning and email you when NDPC posts something new.">
        <form action={checkNow}><Submit className="btn secondary">Check NDPC now</Submit></form>
      </PageHead>
      <Flash sp={sp} />
      {rows.length === 0 ? (
        <Empty><p>Nothing checked yet. Select <b>Check NDPC now</b> to list NDPC&apos;s recent news and documents.</p></Empty>
      ) : (
        <>
          <div className="sec-bar">
            <nav className="sec-tabs" aria-label="Show">{tab("all", `All (${rows.length})`)}{tab("news", `News (${n("news")})`)}{tab("document", `Documents (${n("document")})`)}</nav>
            {last && <span className="meta">Last new item found {fmtWAT(last)}</span>}
          </div>
          {list.map((r) => (
            <div key={r.id} className="rule-row info">
              <span>
                <span className="meta">{r.kind === "news" ? "News" : "Document (PDF)"} · {day(r.published_at)}</span>
                <div><a href={r.url} target="_blank" rel="noreferrer"><b>{r.title}</b></a></div>
                {r.excerpt && <p className="small" style={{ margin: "4px 0 0" }}>{r.excerpt}</p>}
              </span>
              <span className="row" style={{ gap: 8, flexShrink: 0 }}>
                {r.blog_post_id && r.post_status
                  ? <Link className="btn quiet" href={`/secretary/blog/${r.blog_post_id}`}>{r.post_status === "published" ? "Blog post (published)" : "Open blog draft"}</Link>
                  : <form action={draftFromNdpc}><Hidden values={{ id: r.id }} /><Submit className="btn quiet">Write a blog post</Submit></form>}
                {r.kind === "document" && <Link className="btn quiet" href={`/secretary/library?${new URLSearchParams({ title: r.title, source: r.url })}`}>Add to library</Link>}
              </span>
            </div>
          ))}
        </>
      )}
    </>
  );
}
