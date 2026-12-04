// Website privacy check: reads a website's public HTML and judges three things a DPO looks at first.
//   1. Cookies (GAID Art. 19): does the cookie banner give an Accept AND a Reject choice?
//   2. Consent screens (NDPA s.26): are consent boxes on sign-up/contact forms pre-ticked, bundled or hidden?
//   3. Privacy notice (NDPA s.27): is one linked before sign-up, is it clear, and does it say what s.27 requires?
// Pure functions over HTML (no fetching here; lib/site-check.ts fetches). Only what the HTML shows is judged: a banner or
// form drawn by script after the page loads can't be seen, and the result then says "check by hand" rather than guessing.

export type Verdict = "pass" | "fail" | "unsure";
export type CheckKey = "cookies" | "consent" | "notice";
export type CheckItem = { key: CheckKey; verdict: Verdict; summary: string; notes: string[] };
export type WebsiteCheck = { url: string; checked_at: string; items: CheckItem[]; pages: string[]; error?: string };
export type Page = { url: string; html: string };

export const CHECKS: Record<CheckKey, { title: string; law: string }> = {
  cookies: { title: "Website cookies: Accept and Reject choice", law: "GAID Art. 19" },
  consent: { title: "Consent screens: not pre-ticked, bundled or hidden", law: "NDPA s.26" },
  notice: { title: "Privacy notice before sign-up: available, clear and accurate", law: "NDPA s.27" },
};
export const VERDICT_LABEL: Record<Verdict, string> = { pass: "Adequate", fail: "Not adequate", unsure: "Check by hand" };

// ---- small HTML helpers -------------------------------------------------------------------------------------------
const decode = (s: string) => s.replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
/** Visible text: scripts, styles and tags dropped, entities decoded, whitespace collapsed. */
export const textOf = (html: string) => decode(html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<\/(p|div|li|h[1-6]|section|article|tr|td|th)>|<br\s*\/?>/gi, ".\n").replace(/<[^>]+>/g, " ")).replace(/\s*\.\n(\s*\.\n)*/g, ".\n").replace(/[ \t]+/g, " ").trim();
const inline = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = tag.replace(/^<\s*[\w-]+/, "").replace(/\/?>$/, "");
  for (const m of body.matchAll(/([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

function abs(href: string, base: string) {
  try { const u = new URL(href, base); return ["http:", "https:"].includes(u.protocol) ? (u.hash = "", u.toString()) : null; } catch { return null; }
}
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** Every link on the page: absolute address and its text (or its title/aria-label when it has no text). */
export function links(html: string, base: string) {
  const out: { href: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const a = attrs(`<a ${m[1]}>`);
    const href = a.href && !/^(#|mailto:|tel:|javascript:)/i.test(a.href) ? abs(a.href, base) : null;
    if (href) out.push({ href, text: inline(m[2]) || a["aria-label"] || a.title || "" });
  }
  return out;
}

// ---- 1. Cookies -----------------------------------------------------------------------------------------------------
const CMPS: [string, RegExp][] = [
  ["OneTrust", /cdn\.cookielaw\.org|optanon|onetrust/i], ["Cookiebot", /cookiebot/i], ["CookieYes", /cookieyes|cookie-law-info/i],
  ["Osano", /osano\.com/i], ["Termly", /termly\.io/i], ["iubenda", /iubenda/i], ["Complianz", /complianz|cmplz-/i], ["Didomi", /didomi/i],
  ["Usercentrics", /usercentrics/i], ["TrustArc", /trustarc|consent\.truste\.com/i], ["Quantcast Choice", /quantcast\.mgr|choice\.quantcast/i],
  ["CookieHub", /cookiehub/i], ["Cookie Script", /cookie-script\.com/i], ["Borlabs Cookie", /borlabs/i], ["GDPR Cookie Compliance", /moove_gdpr|gdpr-cookie-compliance/i],
  ["Cookie Notice", /cookie-notice|cn-accept-cookie/i], ["Klaro", /klaro(\.min)?\.js|klaro-config/i], ["Axeptio", /axept\.io|axeptio/i],
  ["Google consent message", /fundingchoicesmessages\.google\.com/i], ["Cookie Consent", /cookieconsent(\.min)?\.js|cookieconsent\.initiali[sz]e/i],
];
const TRACKERS: [string, RegExp][] = [
  ["Google Analytics", /google-analytics\.com|googletagmanager\.com\/gtag\/js|gtag\(\s*['"]config['"]\s*,\s*['"](G|UA)-/i],
  ["Google Tag Manager", /googletagmanager\.com\/gtm\.js|['"]GTM-[A-Z0-9]{4,}['"]/],
  ["Meta (Facebook) Pixel", /connect\.facebook\.net\/[^"']*fbevents|fbq\(\s*['"]init/i], ["Hotjar", /static\.hotjar\.com|hotjar\.com\/c\//i],
  ["Microsoft Clarity", /clarity\.ms\/tag/i], ["LinkedIn Insight", /snap\.licdn\.com|_linkedin_partner_id/i], ["TikTok Pixel", /analytics\.tiktok\.com/i],
  ["Google Ads", /googleads\.g\.doubleclick\.net|pagead2\.googlesyndication\.com|gtag\(\s*['"]config['"]\s*,\s*['"]AW-/i],
  ["X (Twitter) Pixel", /static\.ads-twitter\.com/i], ["Mixpanel", /cdn\.mxpnl\.com/i], ["Yandex Metrica", /mc\.yandex\.ru/i],
];
const REJECT = /\b(reject|decline|deny|refuse|disagree|disallow|opt[- ]out)\b|necessary only|only necessary|essential only|only essential|necessary cookies only|\bno,? thanks\b|\b(do not|don't) (accept|allow|agree)\b/i;
const ACCEPT = /\b(accept|allow|agree|got it|ok|okay|understand|understood|consent|dismiss)\b|^(close|x|×|continue)$/i; // "Dismiss" acknowledges, it doesn't let you refuse
const MANAGE = /settings|preferences|customi[sz]e|manage|options|choices/i;

/** Labels of the buttons (and button-like links) in the cookie banner(s) the HTML contains, if any. */
export function bannerButtons(html: string) {
  const starts: number[] = [];
  for (const m of html.matchAll(/<(div|section|aside|dialog|form|footer|span)\b[^>]*\b(?:id|class|aria-label)\s*=\s*["'][^"']*(cookie|consent|gdpr|cc-window|cc-banner)[^"']*["'][^>]*>/gi)) starts.push(m.index!);
  const body = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, (s) => " ".repeat(s.length)); // same offsets, no script text
  for (const m of body.matchAll(/we use cookies|this (web)?site uses cookies|uses? cookies to|by (continuing|using) (to (browse|use) )?(this|our) (web)?site[^<]{0,80}cookies/gi)) starts.push(Math.max(0, m.index! - 800));
  const labels = new Set<string>();
  for (const s of starts) {
    const chunk = body.slice(s, s + 4000);
    if (!/cookie/i.test(inline(chunk))) continue;
    for (const b of chunk.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>|<a\b[^>]*>([\s\S]*?)<\/a>|<input\b[^>]*type=["']?(?:button|submit)["']?[^>]*>/gi)) {
      const t = b[1] ?? b[2] ?? attrs(b[0]).value ?? "";
      const label = inline(t) || attrs(b[0])["aria-label"] || "";
      if (label && label.length <= 40) labels.add(label);
    }
  }
  return [...labels];
}

export function cookieCheck(html: string): CheckItem {
  const cmp = CMPS.find(([, r]) => r.test(html))?.[0];
  const trackers = TRACKERS.filter(([, r]) => r.test(html)).map(([n]) => n);
  const buttons = bannerButtons(html);
  const choices = buttons.filter((b) => REJECT.test(b) || ACCEPT.test(b) || MANAGE.test(b));
  const reject = buttons.find((b) => REJECT.test(b)), accept = buttons.find((b) => !REJECT.test(b) && ACCEPT.test(b)), manage = buttons.find((b) => MANAGE.test(b));
  const notes = [
    ...(cmp ? [`Consent tool: ${cmp}.`] : []),
    ...(trackers.length ? [`Trackers on the home page: ${trackers.join(", ")}.`] : []),
    ...(choices.length ? [`Banner buttons seen: ${choices.map((b) => `"${b}"`).join(", ")}.`] : []),
  ];
  const item = (verdict: Verdict, summary: string): CheckItem => ({ key: "cookies", verdict, summary, notes });
  if (accept && reject) return item("pass", `The cookie banner offers both "${accept}" and "${reject}".`);
  if (accept) return item("fail", `The cookie banner has "${accept}" but no Reject button${manage ? ` (only "${manage}")` : ""}. Rejecting must be as easy as accepting.`);
  if (cmp) return item("unsure", `Uses ${cmp}, a consent tool that can show Accept and Reject, but its banner is drawn by script so this check can't see it. Open the site in a private window and confirm Reject sits beside Accept.`);
  if (trackers.length) return item("fail", `${trackers.join(", ")} ${trackers.length > 1 ? "run" : "runs"} with no cookie banner offering Accept and Reject: visitors get no choice.`);
  return item("pass", "No analytics or advertising trackers were found on the home page, so no cookie banner is needed for now. Add one with Accept and Reject before adding any.");
}

// ---- 2. Consent screens ---------------------------------------------------------------------------------------------
const SIGNUP = /sign[-_ ]?up|register|registration|create[-_ ]?(an?[-_ ])?account|open[-_ ]?(an?[-_ ])?account|get[-_ ]started|join[-_ ]?(us|now)?\b|subscribe|newsletter|enrol|apply[-_ ]?now/i;
const CONTACT = /contact/i;
/** Same-site pages likely to hold a sign-up or contact form: sign-up pages first, then contact. */
export function formPages(html: string, base: string, max = 3) {
  const site = host(base), seen = new Set<string>([base]);
  const pick = (re: RegExp) => links(html, base).filter((l) => host(l.href) === site && (re.test(l.text) || re.test(new URL(l.href).pathname)) && !seen.has(l.href) && seen.add(l.href)).map((l) => l.href);
  return [...pick(SIGNUP), ...pick(CONTACT)].slice(0, max);
}
export const isSignupUrl = (u: string) => { try { return SIGNUP.test(new URL(u).pathname); } catch { return false; } };

const CONSENTISH = /agree|consent|accept|privacy|terms|conditions|marketing|newsletter|offers|promotion|updates|subscribe|\bnews\b|contact me|communications|third[- ]part|partners/i;
const MARKETING = /marketing|newsletter|offers|promotion|promotional|news and|updates|special deals|third[- ]part|partners|subscribe/i;
const TERMS = /terms|conditions|privacy|policy/i;
const HIDDEN_NAME = /consent|opt[-_]?in|marketing|newsletter|subscribe|gdpr|agree|accept[-_]?terms|terms/i;

/** Forms (or, with none, the whole page) that ask for personal data: email, phone, password or a name. */
export function personalForms(html: string) {
  const forms = [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0]);
  const personal = (f: string) => /<input\b[^>]*type=["']?(email|tel|password)\b/i.test(f) || /<input\b[^>]*name=["'][^"']*(e-?mail|phone|mobile|first[-_]?name|last[-_]?name|full[-_]?name|surname)/i.test(f);
  if (forms.length) return forms.filter(personal);
  return personal(html) ? [html] : [];
}

function labelFor(form: string, input: string, at: number, a: Record<string, string>) {
  if (a.id) {
    const m = form.match(new RegExp(`<label\\b[^>]*for=["']${a.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][^>]*>([\\s\\S]*?)</label>`, "i"));
    if (m) return inline(m[1]);
  }
  const before = form.slice(0, at), open = before.lastIndexOf("<label");
  if (open >= 0 && before.indexOf("</label>", open) < 0) { const end = form.indexOf("</label>", at); if (end > 0) return inline(form.slice(at + input.length, end)); }
  return inline(form.slice(at + input.length, at + input.length + 500).split(/<input|<\/(?:label|p|div|li)>/i)[0]).slice(0, 200);
}

/** Pre-ticked, bundled or hidden consent in one form, as plain-language findings. */
export function formIssues(form: string) {
  const issues: string[] = []; let boxes = 0;
  for (const m of form.matchAll(/<input\b[^>]*>/gi)) {
    const a = attrs(m[0]), type = (a.type ?? "text").toLowerCase();
    if (type === "hidden" && HIDDEN_NAME.test(a.name ?? "") && /^(1|true|yes|y|on|checked|agreed?|accepted?|opt-?in)$/i.test(a.value ?? "")) {
      issues.push(`Hidden: a hidden field "${a.name}" records consent as "${a.value}" without asking.`); continue;
    }
    if (type !== "checkbox") continue;
    const label = labelFor(form, m[0], m.index!, a) || a.name || "";
    if (!CONSENTISH.test(label)) continue;
    boxes++;
    const short = label.length > 90 ? `${label.slice(0, 87)}...` : label;
    const hidden = "hidden" in a || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style ?? "");
    if (hidden && "checked" in a) issues.push(`Hidden: "${short}" is ticked and hidden from view.`);
    else if ("checked" in a) issues.push(`Pre-ticked: "${short}" is ticked before the person chooses.`);
    if (TERMS.test(label) && MARKETING.test(label)) issues.push(`Bundled: "${short}" joins accepting the terms or privacy policy with marketing in one box.`);
  }
  const implied = inline(form).match(/by (signing up|registering|clicking|submitting|continuing|creating|subscribing|providing)[^.]{0,220}\b(marketing|newsletter|promotional|offers|third[- ]part\w*)/i);
  if (implied) issues.push(`Bundled: "${implied[0].slice(0, 120)}..." makes marketing a condition of using the form.`);
  return { issues, boxes };
}

export function consentCheck(pages: Page[]): CheckItem {
  const notes: string[] = []; let forms = 0, boxes = 0; const where: string[] = [];
  for (const p of pages) {
    const found = personalForms(p.html);
    if (!found.length) continue;
    forms += found.length; where.push(new URL(p.url).pathname || "/");
    for (const f of found) { const r = formIssues(f); boxes += r.boxes; notes.push(...r.issues.map((i) => `${i} (${new URL(p.url).pathname || "/"})`)); }
  }
  const pageList = [...new Set(where)].join(", ");
  if (notes.length) return { key: "consent", verdict: "fail", summary: `Consent isn't freely given on ${pageList}: boxes must start unticked, be separate for each purpose and be visible.`, notes };
  if (!forms) return { key: "consent", verdict: "unsure", summary: "No sign-up, registration or contact form was found on the pages checked (forms drawn by script can't be seen). Check the sign-up screen by hand.", notes: [] };
  return {
    key: "consent", verdict: "pass",
    summary: boxes
      ? `Checked ${forms} form${forms > 1 ? "s" : ""} that collect personal data (${pageList}): consent boxes start unticked, are separate from the terms and none are hidden.`
      : `Checked ${forms} form${forms > 1 ? "s" : ""} that collect personal data (${pageList}): none pre-ticks, bundles or hides consent. If marketing is sent, add a separate, unticked opt-in.`,
    notes: [],
  };
}

// ---- 3. Privacy notice ----------------------------------------------------------------------------------------------
/** The privacy notice the page links to, if any (link text first, then the address). */
export function findPrivacyLink(html: string, base: string) {
  const all = links(html, base).filter((l) => !/breach|report|complain|news|blog|article|press/i.test(`${l.text} ${l.href}`));
  return all.find((l) => l.text.length <= 60 && /privacy (policy|notice|statement|cent(re|er))|data (protection|privacy) (policy|notice|statement)|^privacy$|privacy (&|and) cookie/i.test(l.text))?.href
    ?? all.find((l) => /privacy[-_]?(policy|notice|statement)?\/?$|data[-_]protection[-_](policy|notice|statement)/i.test(new URL(l.href).pathname))?.href ?? null;
}

/** A page with almost nothing on it: a "Loading" bot check, or a site drawn entirely by script. */
export const emptyPage = (html: string) => textOf(html).split(/\s+/).filter(Boolean).length < 40 && links(html, "https://x.invalid/").length < 3;

const ELEMENTS: [string, (t: string) => boolean][] = [
  ["who the organisation is and how to contact it", (t) => /\bcontact|e-?mail|address|telephone|phone/i.test(t) && /@|\+?234|street|road|avenue|crescent|close,|lagos|abuja|nigeria/i.test(t)],
  ["the lawful basis for processing", (t) => /lawful basis|legal basis|legal ground|lawful ground|bases? (of|for) processing|legitimate interest|performance of (a |the )?contract|legal obligation|vital interest/i.test(t)],
  ["the purposes of processing", (t) => /purpose|how we use|we use (your|the|personal)/i.test(t)],
  ["who the data is shared with", (t) => /third[- ]part|share|disclos|recipient|service provider|processor/i.test(t)],
  ["how long data is kept", (t) => /retain|retention|kept for|keep (your|personal|the|it)[^.]{0,80}(for|as long|until)|stored for|store[^.]{0,40}for (a period|as long|\d)/i.test(t)],
  ["the data subject's rights (access, correction, deletion, objection)", (t) => /right/i.test(t) && [/\baccess\b/i, /rectif|correct/i, /eras|delet/i, /\bobject/i, /portab/i, /withdraw/i, /restrict/i].filter((r) => r.test(t)).length >= 3],
  ["the right to complain to the NDPC", (t) => /Nigeria Data Protection Commission|\bNDPC\b/i.test(t)],
  ["automated decision-making or profiling", (t) => /automated|profiling/i.test(t)],
  ["transfers outside Nigeria", (t) => /outside (of )?Nigeria|cross[- ]border|international(ly)? transfer|transfer[^.]{0,80}(other countr|abroad|outside|overseas|international)/i.test(t)],
];

/** Average words per sentence, over sentences of three words or more. */
export function sentenceLength(text: string) {
  const s = text.split(/(?<=[.!?;:])\s+|\n+/).map((x) => x.trim().split(/\s+/).length).filter((n) => n >= 3);
  return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length) : 0;
}

/** s.27 review of the notice's text. `signups` are sign-up pages found, each with whether it links the notice. */
export function noticeCheck(notice: { url: string; html?: string; error?: string } | null, signups: { url: string; linked: boolean }[] = []): CheckItem {
  if (!notice) return { key: "notice", verdict: "fail", summary: "No privacy notice is linked from the home page or sign-up pages, so people can't read it before they give their data.", notes: [] };
  if (notice.error) {
    if (/didn't return a web page/.test(notice.error)) return { key: "notice", verdict: "unsure", summary: `The privacy notice is a document, not a web page (${notice.url}). Open it and review it by hand.`, notes: [] };
    if (/\((404|410)\)/.test(notice.error)) return { key: "notice", verdict: "fail", summary: `The privacy notice link is broken: ${notice.error}`, notes: [notice.url] };
    return { key: "notice", verdict: "unsure", summary: `A privacy notice is linked but couldn't be opened just now (${notice.error}). Check again later or open it by hand.`, notes: [notice.url] };
  }
  // The notice's own text: menus, headers, footers and forms (e.g. a newsletter box) left out.
  const text = textOf((notice.html ?? "").replace(/<(nav|header|footer|form|aside)\b[\s\S]*?<\/\1>/gi, " ")), words = text.split(/\s+/).filter(Boolean).length;
  if (words < 150) return { key: "notice", verdict: "unsure", summary: `A privacy notice is linked (${notice.url}) but its text couldn't be read: it is very short or drawn by script. Open it and review it by hand.`, notes: [] };
  const notes: string[] = [];
  if (words < 300) notes.push(`Too short (${words} words) to cover what s.27 requires.`);
  const missing = ELEMENTS.filter(([, test]) => !test(text)).map(([n]) => n);
  if (missing.length) notes.push(`Doesn't say: ${missing.join("; ")}.`);
  if (!/Nigeria Data Protection Act|\bNDPA\b|NDP Act/i.test(text)) {
    notes.push(/NDPR|Nigeria Data Protection Regulation/i.test(text) ? "Refers to the NDPR 2019 but not the Nigeria Data Protection Act 2023, which now governs."
      : /GDPR|General Data Protection Regulation/i.test(text) ? "Written around the GDPR; doesn't refer to the Nigeria Data Protection Act 2023."
      : "Doesn't name the Nigeria Data Protection Act 2023.");
  }
  const dated = text.match(/(last (updated|revised|modified|reviewed)|effective (date|from|as of)|updated on|date of last (update|revision))[^0-9]{0,40}(?:[0-9]{1,2}[^0-9]{1,12})?(?<year>(?:19|20)\d{2})/i)?.groups?.year;
  if (dated && Number(dated) < 2023) notes.push(`Last updated in ${dated}, before the NDPA 2023.`);
  const avg = sentenceLength(text);
  if (avg > 30) notes.push(`Hard to read: sentences average ${avg} words. s.27(2) asks for clear, plain language.`);
  for (const s of signups.filter((x) => !x.linked)) notes.push(`The sign-up page ${new URL(s.url).pathname} doesn't link the privacy notice, so people can't read it before signing up.`);
  if (!notes.length) return { key: "notice", verdict: "pass", summary: `Privacy notice found (${notice.url}): it is linked before sign-up, reads clearly, refers to the NDPA 2023 and covers what s.27 lists.`, notes: [] };
  return { key: "notice", verdict: "fail", summary: `Privacy notice found (${notice.url}) but it falls short of s.27.`, notes };
}
