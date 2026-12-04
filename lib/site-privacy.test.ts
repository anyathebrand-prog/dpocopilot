import { test } from "node:test";
import assert from "node:assert/strict";
import { cookieCheck, consentCheck, noticeCheck, findPrivacyLink, formPages, formIssues, bannerButtons } from "./site-privacy.ts";

const ga = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123"></script>`;

test("cookie banner with Accept and Reject passes", () => {
  const html = `<html>${ga}<div id="cookie-banner"><p>We use cookies to improve your visit.</p><button>Accept all</button><button>Reject all</button><a href="/cookies">Cookie policy</a></div></html>`;
  assert.deepEqual(bannerButtons(html).sort(), ["Accept all", "Cookie policy", "Reject all"]);
  assert.equal(cookieCheck(html).verdict, "pass");
});

test("cookie banner with only Accept (or Accept + Settings) fails", () => {
  const r = cookieCheck(`<div class="cookie-notice">This website uses cookies. <button>Got it</button><a href="#">Cookie settings</a></div>`);
  assert.equal(r.verdict, "fail");
  assert.match(r.summary, /"Got it" but no Reject button \(only "Cookie settings"\)/);
});

test("'Do not accept' and 'Necessary only' count as Reject", () => {
  assert.equal(cookieCheck(`<div id="gdpr-consent">We use cookies <button>I accept</button><button>Do not accept</button></div>`).verdict, "pass");
  assert.equal(cookieCheck(`<div id="cc">This site uses cookies <button>Allow</button><button>Necessary only</button></div>`).verdict, "pass");
});

test("trackers with no banner fail; a known consent tool without a visible banner is 'check by hand'", () => {
  const none = cookieCheck(`<html>${ga}<script>fbq('init','123')</script><p>Welcome</p></html>`);
  assert.equal(none.verdict, "fail");
  assert.match(none.summary, /Google Analytics, Meta \(Facebook\) Pixel run with no cookie banner/);
  const cmp = cookieCheck(`<html>${ga}<script src="https://cdn.cookielaw.org/scripttemplates/otSDKStub.js"></script></html>`);
  assert.equal(cmp.verdict, "unsure");
  assert.match(cmp.summary, /OneTrust/);
});

test("no trackers and no banner passes", () => {
  assert.equal(cookieCheck(`<html><p>Hello</p></html>`).verdict, "pass");
});

const form = (inner: string) => `<form action="/signup"><input type="email" name="email"><input type="password" name="pw">${inner}<button>Sign up</button></form>`;

test("pre-ticked, bundled and hidden consent are caught", () => {
  assert.match(formIssues(form(`<label><input type="checkbox" name="news" checked> Send me offers and updates</label>`)).issues[0], /^Pre-ticked: "Send me offers and updates"/);
  assert.match(formIssues(form(`<input type="checkbox" id="t"><label for="t">I agree to the Terms and Privacy Policy and to receive marketing emails</label>`)).issues[0], /^Bundled:/);
  assert.match(formIssues(form(`<input type="hidden" name="marketing_consent" value="1">`)).issues[0], /^Hidden: a hidden field "marketing_consent"/);
  assert.match(formIssues(form(`<input type="checkbox" name="optin" checked style="display:none"> <span>Subscribe to newsletter</span>`)).issues[0], /^Hidden:/);
  assert.match(formIssues(form(`<p>By signing up you agree to receive marketing messages from our partners.</p>`)).issues[0], /^Bundled:/);
});

test("separate, unticked consent passes; a page with no forms is 'check by hand'", () => {
  const ok = form(`<label><input type="checkbox" name="terms" required> I agree to the Terms</label><label><input type="checkbox" name="news"> Send me the newsletter</label>`);
  assert.deepEqual(formIssues(ok).issues, []);
  const r = consentCheck([{ url: "https://acme.ng/signup", html: ok }]);
  assert.equal(r.verdict, "pass");
  assert.match(r.summary, /\/signup/);
  assert.equal(consentCheck([{ url: "https://acme.ng/", html: "<p>No forms</p>" }]).verdict, "unsure");
  assert.equal(consentCheck([{ url: "https://acme.ng/", html: `<form><input name="q" type="search"></form>` }]).verdict, "unsure"); // a search box isn't personal data
});

test("finds the privacy notice and same-site sign-up/contact pages", () => {
  const home = `<a href="/about">About</a><a href="/legal/pp">Privacy Policy</a><a href="/register">Open an account</a><a href="https://other.com/signup">Sign up</a><a href="/contact-us">Contact</a><a href="mailto:a@b.c">Email</a>`;
  assert.equal(findPrivacyLink(home, "https://www.acme.ng/"), "https://www.acme.ng/legal/pp");
  assert.equal(findPrivacyLink(`<a href="/data-protection-notice">Read</a>`, "https://acme.ng/"), "https://acme.ng/data-protection-notice");
  assert.equal(findPrivacyLink(`<a href="/terms">Terms</a>`, "https://acme.ng/"), null);
  assert.deepEqual(formPages(home, "https://www.acme.ng/"), ["https://www.acme.ng/register", "https://www.acme.ng/contact-us"]);
});

const fullNotice = `<h1>Privacy Notice</h1><p>Last updated: 4 March 2025.</p>
<p>Acme Bank Plc, 12 Marina Road, Lagos, Nigeria is the data controller. Contact our Data Protection Officer at dpo@acme.ng.</p>
<p>We process personal data under the Nigeria Data Protection Act 2023. Our lawful basis is consent, performance of a contract, legal obligation or legitimate interest.</p>
<p>We use your data for the purposes of opening accounts, preventing fraud and meeting regulatory duties.</p>
<p>We share data with service providers and regulators who are recipients bound by contract.</p>
<p>We retain records for six years after the account closes, then delete them.</p>
<p>You have the right to access, correct, delete, object to, restrict and port your data, and to withdraw consent at any time.</p>
<p>You may complain to the Nigeria Data Protection Commission (NDPC).</p>
<p>We do not make decisions by automated means or profiling that affect you.</p>
<p>Where we transfer data outside Nigeria we use safeguards the NDPA allows.</p>
${"<p>We keep your information safe and only use it in the ways this notice explains to you.</p>".repeat(20)}`;

test("a complete, current, readable notice passes", () => {
  const r = noticeCheck({ url: "https://acme.ng/privacy", html: fullNotice });
  assert.equal(r.verdict, "pass", r.notes.join(" | "));
});

test("an old GDPR-style notice fails with what's missing", () => {
  const old = `<p>Last updated: January 2019.</p><p>This policy follows the GDPR. We collect your email address to send you news.</p>${"<p>We value your privacy and protect your information carefully at all times.</p>".repeat(30)}`;
  const r = noticeCheck({ url: "https://acme.ng/privacy", html: old });
  assert.equal(r.verdict, "fail");
  const all = r.notes.join(" ");
  assert.match(all, /lawful basis/);
  assert.match(all, /right to complain to the NDPC/);
  assert.match(all, /GDPR; doesn't refer to the Nigeria Data Protection Act 2023/);
  assert.match(all, /Last updated in 2019/);
});

test("no notice fails; a PDF notice is 'check by hand'; a sign-up page without the link fails", () => {
  assert.equal(noticeCheck(null).verdict, "fail");
  assert.equal(noticeCheck({ url: "https://acme.ng/p.pdf", error: "acme.ng didn't return a web page." }).verdict, "unsure");
  const r = noticeCheck({ url: "https://acme.ng/privacy", html: fullNotice }, [{ url: "https://acme.ng/signup", linked: false }]);
  assert.equal(r.verdict, "fail");
  assert.match(r.notes[0], /sign-up page \/signup doesn't link the privacy notice/);
});

test("notice errors: 404 fails, a busy server is 'check by hand'; a script-drawn notice is 'check by hand'", () => {
  assert.equal(noticeCheck({ url: "https://acme.ng/privacy", error: "acme.ng answered with an error (404)." }).verdict, "fail");
  assert.equal(noticeCheck({ url: "https://acme.ng/privacy", error: "acme.ng answered with an error (429)." }).verdict, "unsure");
  const shell = `<nav>${"<a href='/x'>Menu item</a>".repeat(80)}</nav><div id="app"></div><footer>${"Privacy Notice Cookie Notice Terms ".repeat(30)}</footer>`;
  assert.equal(noticeCheck({ url: "https://acme.ng/privacy", html: shell }).verdict, "unsure");
});
