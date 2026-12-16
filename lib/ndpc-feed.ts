// NDPC's own website (ndpc.gov.ng, WordPress): its news posts and the documents (PDFs) it uploads, read from the
// site's public JSON API (/wp-json/wp/v2). No database here, so the parsing can be tested on its own.

export type NdpcItem = { kind: "news" | "document"; source_id: number; title: string; url: string; excerpt: string; published_at: string };

// NDPC_SITE_URL points the check at a stand-in for tests; production reads NDPC's own site.
const SITE = () => (process.env.NDPC_SITE_URL ?? "https://ndpc.gov.ng").replace(/\/$/, "");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
/** WordPress text to plain text: tags removed, entities decoded, spaces collapsed. */
export function plain(html: string) {
  return html.replace(/<[^>]*>/g, " ")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n: string) => String.fromCodePoint(n[0].toLowerCase() === "x" ? parseInt(n.slice(1), 16) : Number(n)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, " ").trim();
}

type Raw = Record<string, unknown>;
const rendered = (v: unknown) => plain(String((v as { rendered?: unknown })?.rendered ?? ""));
const when = (r: Raw) => new Date(`${String(r.date_gmt ?? r.date)}Z`).toISOString(); // date_gmt is UTC without a zone

/** WordPress ends a cut-short summary with "[…]": shown as a single "…". */
function excerpt(t: string) {
  const cut = /\s*\[(…|\.\.\.)\]$/.test(t), x = t.replace(/\s*\[(…|\.\.\.)\]$/, "");
  return (cut && !x.endsWith("…") ? `${x}…` : x).slice(0, 600);
}

export function parseNews(rows: Raw[]): NdpcItem[] {
  return rows.filter((r) => Number(r.id) && r.link).map((r) => ({
    kind: "news" as const, source_id: Number(r.id), title: rendered(r.title) || "Untitled", url: String(r.link),
    excerpt: excerpt(rendered(r.excerpt)), published_at: when(r),
  }));
}

export function parseDocuments(rows: Raw[]): NdpcItem[] {
  return rows.filter((r) => Number(r.id) && r.source_url).map((r) => ({
    kind: "document" as const, source_id: Number(r.id), title: rendered(r.title).replace(/[_-]+/g, " ").trim() || "Untitled document",
    url: String(r.source_url), excerpt: "", published_at: when(r),
  }));
}

async function get(path: string): Promise<Raw[]> {
  const r = await fetch(`${SITE()}/wp-json/wp/v2/${path}`, { headers: { "user-agent": "DPO Copilot (NDPC updates check)", accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`NDPC site answered ${r.status} for ${path.split("?")[0]}`);
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error("NDPC site changed: expected a list");
  return rows;
}

/** The 20 latest news posts and the 20 latest uploaded PDFs. Throws if NDPC's site can't be reached. */
export async function latestNdpc(): Promise<NdpcItem[]> {
  const [news, docs] = await Promise.all([
    get("posts?per_page=20&_fields=id,date,date_gmt,link,title,excerpt"),
    get("media?per_page=20&mime_type=application/pdf&_fields=id,date,date_gmt,title,source_url"),
  ]);
  return [...parseNews(news), ...parseDocuments(docs)];
}
