// Reads a public website's text for proposal drafting. The URL is typed by a user, so the server only fetches
// public addresses: every hop (including redirects) is resolved and refused if it points at a private,
// loopback, link-local or metadata address. Small, slow or non-HTML responses are cut short.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 1_500_000, MAX_TEXT = 20_000, TIMEOUT = 8_000, HOPS = 3;

/** "example.com" or "https://example.com/about" → a normalised https/http URL, or null. */
export function websiteUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (!["http:", "https:"].includes(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
    u.hash = "";
    return u.toString().slice(0, 300);
  } catch { return null; }
}

function privateV4(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
function privateIp(ip: string) {
  if (isIP(ip) === 4) return privateV4(ip);
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateV4(mapped[1]);
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || /^ff/.test(v6) || v6.startsWith("64:ff9b:") || v6.startsWith("2001:db8");
}

async function publicHost(host: string) {
  const h = host.replace(/^\[|\]$/g, "");
  if (/^localhost$|\.local$|\.internal$/i.test(h)) return false;
  const addrs = isIP(h) ? [{ address: h }] : await lookup(h, { all: true }).catch(() => []);
  return addrs.length > 0 && addrs.every((a) => !privateIp(a.address));
}

const decode = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** The page's title, description and visible text (scripts, styles, menus and footers dropped). */
export function pageText(html: string) {
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const desc = decode(html.match(/<meta[^>]+name=["'](?:description|og:description)["'][^>]*content=["']([^"']*)["']/i)?.[1]
    ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i)?.[1] ?? "").trim();
  const body = decode(html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|section|article|br|tr)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 2).join("\n");
  return { title, description: desc, text: body.slice(0, MAX_TEXT) };
}

/** Fetch a public web page's HTML (redirects followed, each hop checked). Throws a plain-language error the user can act on. */
export async function fetchPage(url: string, agent = "DPOCopilot-ProposalReader/1.0"): Promise<{ html: string; url: string }> {
  let at = url;
  for (let hop = 0; hop <= HOPS; hop++) {
    const u = new URL(at);
    if (!["http:", "https:"].includes(u.protocol)) throw new Error("The website must start with http:// or https://.");
    if (!(await publicHost(u.hostname))) throw new Error(`We couldn't reach ${u.hostname}. Check the website address.`);
    const res = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT), headers: { "user-agent": agent, accept: "text/html,text/plain" } })
      .catch(() => { throw new Error(`We couldn't reach ${u.hostname}. Check the website address.`); });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { at = new URL(res.headers.get("location")!, at).toString(); continue; }
    if (!res.ok) throw new Error(`${u.hostname} answered with an error (${res.status}).`);
    if (!/text\/html|text\/plain/i.test(res.headers.get("content-type") ?? "text/html")) throw new Error(`${u.hostname} didn't return a web page.`);
    const reader = res.body?.getReader(); const parts: Uint8Array[] = []; let size = 0;
    while (reader) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; if (size > MAX_BYTES) { await reader.cancel(); break; } }
    return { html: new TextDecoder().decode(Buffer.concat(parts)), url: at };
  }
  throw new Error("The website redirected too many times.");
}

/** Fetch a public website's home (or given) page as text. Throws a plain-language error the user can act on. */
export async function siteText(url: string) {
  return pageText((await fetchPage(url)).html);
}
