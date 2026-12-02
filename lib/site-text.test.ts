import { test } from "node:test";
import assert from "node:assert/strict";
import { websiteUrl, pageText, siteText } from "./site-text.ts";

test("website addresses are normalised; anything else is refused", () => {
  assert.equal(websiteUrl("www.example.com"), "https://www.example.com/");
  assert.equal(websiteUrl("http://example.com/about#team"), "http://example.com/about");
  assert.equal(websiteUrl(""), null);
  assert.equal(websiteUrl("not a website"), null);
  assert.equal(websiteUrl("ftp://example.com"), null);
  assert.equal(websiteUrl("javascript:alert(1)"), null);
  assert.equal(websiteUrl("https://user:pass@example.com"), null);
});

test("page text keeps title, description and body; drops scripts and menus", () => {
  const t = pageText(`<html><head><title>Acme Bank</title><meta name="description" content="Retail banking for Nigerians &amp; SMEs"><script>var x = "secret";</script></head>
    <body><nav>Home About Contact</nav><h1>Welcome</h1><p>We serve 2 million customers across 36 states.</p><footer>© Acme</footer></body></html>`);
  assert.equal(t.title, "Acme Bank");
  assert.equal(t.description, "Retail banking for Nigerians & SMEs");
  assert.match(t.text, /2 million customers/);
  assert.doesNotMatch(t.text, /secret|Home About|© Acme/);
});

test("internal and private addresses are never fetched", async () => {
  for (const u of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/", "http://192.168.1.1/", "http://[::1]/", "http://printer.local/"])
    await assert.rejects(siteText(u), /couldn't reach/, u);
});
