// NDPC's public list of organisations that filed a compliance audit (https://services.ndpc.gov.ng/repo/?flp=audit).
// The page loads its table from a JSON feed per audit year; the feed's address is read from the page, so a new link keeps working.
import type { Filing, Dpco } from "./ndpc-match";

// NDPC_REPO_URL points the lookups at a stand-in for tests; production uses NDPC's own site.
const REPO = process.env.NDPC_REPO_URL ?? "https://services.ndpc.gov.ng/repo/";
const PAGE = `${REPO}?flp=audit`;
const TTL = 12 * 3600_000;
const cache = new Map<string, { at: number; list: Filing[] }>(); // shortcut: per-process memory; one install, a few lookups a day

async function feedUrl() {
  const html = await (await fetch(PAGE, { signal: AbortSignal.timeout(30_000) })).text();
  const m = html.match(/https:\/\/services\.ndpc\.gov\.ng\/dpimp\/engine\/print\.php\?[^'"\s]*name=Audit%20File/);
  if (!m) throw new Error("NDPC audit page changed: feed link not found");
  return m[0];
}

/** Every organisation NDPC lists as having filed its audit for the year. Cached for 12 hours. Throws if NDPC can't be reached. */
export async function auditFilings(year: number): Promise<Filing[]> {
  const hit = cache.get(String(year));
  if (hit && Date.now() - hit.at < TTL) return hit.list;
  const r = await fetch(`${await feedUrl()}&nd=${year}`, { signal: AbortSignal.timeout(90_000) });
  const rows: unknown[][] = (await r.json())?.data ?? [];
  const list = rows.map((x) => ({ name: String(x[0] ?? "").trim(), year: String(x[2] ?? year), ref: String(x[3] ?? "") })).filter((f) => f.name);
  cache.set(String(year), { at: Date.now(), list });
  return list;
}

// ---- Licensed DPCOs (https://services.ndpc.gov.ng/repo/?flp=dpco), checked when a DPCO firm signs up ---------------
const DPCO_PAGE = `${REPO}?flp=dpco`;
let dpcoCache: { at: number; list: Dpco[] } | null = null;

/** Every DPCO NDPC lists, with its licence status (Active or Expired). Cached for 12 hours. Throws if NDPC can't be reached. */
export async function licensedDpcos(): Promise<Dpco[]> {
  if (dpcoCache && Date.now() - dpcoCache.at < TTL) return dpcoCache.list;
  const html = await (await fetch(DPCO_PAGE, { signal: AbortSignal.timeout(20_000) })).text();
  const feed = html.match(/https?:\/\/[^'"\s]*\/print\.php\?[^'"\s]*name=Licensed%20DPCOs/)?.[0];
  if (!feed) throw new Error("NDPC DPCO page changed: feed link not found");
  const rows: unknown[][] = (await (await fetch(feed, { signal: AbortSignal.timeout(30_000) })).json())?.data ?? [];
  const list = rows.map((x) => ({ name: String(x[0] ?? "").trim(), status: String(x[5] ?? "").trim(), state: String(x[4] ?? "").trim() })).filter((d) => d.name);
  if (!list.length) throw new Error("NDPC DPCO list came back empty");
  dpcoCache = { at: Date.now(), list };
  return list;
}
