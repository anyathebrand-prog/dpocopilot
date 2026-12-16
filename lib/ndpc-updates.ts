// The daily NDPC check: new news posts and documents on ndpc.gov.ng are saved and emailed to every Secretary.
// Runs from /api/cron/car-reminders each morning and from "Check NDPC now" on /secretary/ndpc.
import { q } from "./db";
import { send } from "./auth";
import { latestNdpc, type NdpcItem } from "./ndpc-feed";
import { COUNTRY } from "./country";

const APP = () => process.env.APP_URL ?? "http://localhost:3000";
const day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: COUNTRY.timeZone }).format(new Date(d));

export type NdpcCheck = { found: number; added: number; emailed: number; first?: true } | { error: string };

export async function checkNdpcUpdates(): Promise<NdpcCheck> {
  let items: NdpcItem[];
  try { items = await latestNdpc(); }
  catch (e) { console.error("[ndpc-updates]", e); return { error: e instanceof Error ? e.message : String(e) }; }
  // The first check only records what NDPC already has, so nobody is emailed 40 old items.
  const first = !(await q("select 1 from ndpc_updates limit 1")).length;
  const added: NdpcItem[] = [];
  for (const i of items) {
    const r = await q(`insert into ndpc_updates (kind, source_id, title, url, excerpt, published_at) values ($1,$2,$3,$4,$5,$6)
      on conflict (kind, source_id) do nothing returning id`, [i.kind, i.source_id, i.title, i.url, i.excerpt, i.published_at]);
    if (r.length) added.push(i);
  }
  if (first || !added.length) return { found: items.length, added: added.length, emailed: 0, ...(first ? { first: true as const } : {}) };

  added.sort((a, b) => b.published_at.localeCompare(a.published_at));
  const subject = added.length === 1 ? `NDPC: ${added[0].title}`.slice(0, 150) : `NDPC posted ${added.length} new items`;
  // The NDPC updates link comes first: the email layout turns the first link into the button (under the text).
  const body = `NDPC posted ${added.length === 1 ? "something new" : `${added.length} new items`} on ndpc.gov.ng.

To write a blog post about ${added.length === 1 ? "it" : "any of them"} or add a document to the regulatory library, open NDPC updates: ${APP()}/secretary/ndpc

${added.map((i) => `${i.kind === "news" ? "News" : "Document"}, ${day(i.published_at)}
${i.title}${i.excerpt ? `\n${i.excerpt}` : ""}
${i.url}`).join("\n\n")}`;
  let emailed = 0;
  for (const s of await q<{ email: string }>("select email from users where platform_role = 'secretary' and status = 'active'")) {
    await send("email", s.email, "ndpc_updates", subject, { body }); // never throws; a failed delivery is logged
    emailed++;
  }
  return { found: items.length, added: added.length, emailed };
}
