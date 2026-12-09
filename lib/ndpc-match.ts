// Matching company names against NDPC's published list of audited organisations.
export type Filing = { name: string; year: string; ref: string };

const SUFFIX = /\b(limited|ltd|plc|nig|nigeria|ng|llc|inc|co|company|enterprises?|ventures?|the)\b/g;
/** Lowercase, drop brackets, punctuation and common company suffixes. */
export const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();

/** Filings whose name matches the query: exact (after normalising) first, then names containing every word of it. */
export function findFilings(list: Filing[], query: string, limit = 20) {
  const q = norm(query), words = q.split(" ").filter(Boolean);
  if (!words.length) return [];
  const scored: [number, Filing][] = [];
  for (const f of list) {
    const n = norm(f.name), raw = f.name.toLowerCase();
    if (n === q) scored.push([0, f]);
    else if (words.every((w) => n.split(" ").includes(w))) scored.push([1, f]);
    else if (raw.includes(query.trim().toLowerCase())) scored.push([2, f]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, limit).map(([exact, f]) => ({ ...f, exact: exact === 0 }));
}

// ---- Licensed DPCOs (services.ndpc.gov.ng/repo/?flp=dpco) --------------------------------------------------------
export type Dpco = { name: string; status: string; state?: string };

/** Edit distance between two short strings (for near-miss spellings of a firm name). */
function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * A firm name against NDPC's list of licensed DPCOs. `match` is the listed DPCO with the same name once case,
 * punctuation and company suffixes (Ltd, Limited, Nigeria…) are set aside, preferring an Active licence over an Expired one.
 * Otherwise `close` holds up to five listed names that look like what was typed, best first.
 */
export function matchDpco(list: Dpco[], query: string): { match: Dpco | null; close: string[] } {
  const q = norm(query), words = q.split(" ").filter(Boolean);
  if (!words.length) return { match: null, close: [] };
  const exact = list.filter((d) => norm(d.name) === q);
  if (exact.length) return { match: exact.find((d) => /^active$/i.test(d.status)) ?? exact[0], close: [] };
  const scored: [number, string][] = [];
  for (const d of list) {
    const n = norm(d.name), ws = n.split(" ").filter(Boolean);
    if (!ws.length) continue;
    const shared = words.filter((w) => ws.includes(w)).length, overlap = shared / new Set([...words, ...ws]).size;
    const typo = Math.max(q.length, n.length) >= 6 && distance(q, n) <= Math.max(2, Math.floor(Math.max(q.length, n.length) / 8));
    const score = typo ? 2 : overlap >= 0.5 ? 1 + overlap : n.includes(q) || q.includes(n) ? 1 : 0;
    if (score) scored.push([score, d.name]);
  }
  return { match: null, close: [...new Set(scored.sort((a, b) => b[0] - a[0] || a[1].length - b[1].length).map(([, n]) => n))].slice(0, 5) };
}

/** A DPCO firm's NDPC licence status (firms.ndpc_dpco_status) as shown to the Secretary: label and flag colour. */
export const NDPC_LABEL: Record<string, [string, string]> = {
  active: ["NDPC: licensed (Active)", "ok"], expired: ["NDPC: licence Expired", "warn"],
  unverified: ["NDPC: not yet verified", "warn"], not_listed: ["NDPC: not on the DPCO list", "bad"],
};
