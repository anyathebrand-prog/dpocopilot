// Runs the website privacy check (lib/site-privacy.ts) against a live site and stores the latest result on the client or
// the DPCO firm. Fetches only public addresses (lib/site-text.ts refuses private ones): the home page, then in parallel
// up to three sign-up/contact pages and the privacy notice. Never throws: a site that can't be reached is stored as an error.
import { fetchPage, websiteUrl } from "./site-text";
import { cookieCheck, consentCheck, noticeCheck, findPrivacyLink, emptyPage, formPages, isSignupUrl, personalForms, type Page, type WebsiteCheck } from "./site-privacy";
import { q } from "./db";

const AGENT = "Mozilla/5.0 (compatible; DPOCopilot-WebsiteCheck/1.0)";

export async function checkWebsite(raw: string): Promise<WebsiteCheck> {
  const checked_at = new Date().toISOString(), url = websiteUrl(raw);
  if (!url) return { url: raw, checked_at, items: [], pages: [], error: "That isn't a website address. Enter it like example.com." };
  let home: Page;
  try { home = await fetchPage(url, AGENT); } catch (e) { return { url, checked_at, items: [], pages: [], error: (e as Error).message }; }
  if (emptyPage(home.html)) return { url: home.url, checked_at, items: [], pages: [home.url], error: "The site showed a loading or bot-check page instead of its content, so it can't be checked automatically. Check it by hand in a browser." };
  const linked = findPrivacyLink(home.html, home.url);
  const [more, notice] = await Promise.all([
    Promise.all(formPages(home.html, home.url).map((u) => fetchPage(u, AGENT).catch(() => null))),
    linked ? fetchPage(linked, AGENT).then((p) => ({ url: linked, html: p.html }), (e) => ({ url: linked, error: (e as Error).message })) : Promise.resolve(null),
  ]);
  const pages = [home, ...more.filter((p): p is Page => !!p)];
  // A notice linked only from the sign-up page still counts as available before sign-up.
  const fallback = linked ? null : pages.map((p) => findPrivacyLink(p.html, p.url)).find(Boolean);
  const noticeResult = notice ?? (fallback ? await fetchPage(fallback, AGENT).then((p) => ({ url: fallback, html: p.html }), (e) => ({ url: fallback, error: (e as Error).message })) : null);
  const signups = pages.slice(1).filter((p) => isSignupUrl(p.url) && personalForms(p.html).length).map((p) => ({ url: p.url, linked: !!findPrivacyLink(p.html, p.url) }));
  return { url: home.url, checked_at, pages: pages.map((p) => p.url), items: [cookieCheck(home.html), consentCheck(pages), noticeCheck(noticeResult, signups)] };
}

/** Check the client's saved website and store the result (or clear it when there is no website). */
export async function checkClientWebsite(clientId: string) {
  const row = (await q<{ website: string | null }>("select website from clients where id = $1", [clientId]))[0];
  const result = row?.website ? await checkWebsite(row.website) : null;
  await q("update clients set website_check = $2 where id = $1", [clientId, result ? JSON.stringify(result) : null]);
  return result;
}

/** Check the DPCO firm's own website and store the result (or clear it when there is no website). */
export async function checkFirmWebsite(firmId: string) {
  const row = (await q<{ website: string | null }>("select website from firms where id = $1", [firmId]))[0];
  const result = row?.website ? await checkWebsite(row.website) : null;
  await q("update firms set website_check = $2 where id = $1", [firmId, result ? JSON.stringify(result) : null]);
  return result;
}
