import { test } from "node:test";
import assert from "node:assert/strict";
import { plain, parseNews, parseDocuments } from "./ndpc-feed.ts";

test("WordPress text becomes plain text", () => {
  assert.equal(plain("Governing Africa&#8217;s AI Future &amp; <b>Data</b>&nbsp;Trust"), "Governing Africa’s AI Future & Data Trust");
  assert.equal(plain("<p>One\n\n two &hellip;</p>\n"), "One two …");
  assert.equal(plain("&#x2019;&unknown;"), "’&unknown;");
});

test("news posts keep id, title, link, summary and UTC date", () => {
  const [n] = parseNews([{ id: 9111, date: "2026-12-11T18:23:09", date_gmt: "2026-12-11T17:23:09", link: "https://ndpc.gov.ng/a-post/",
    title: { rendered: "NDPC Mandates Impact Assessments" }, excerpt: { rendered: "<p>The Commission said &hellip; [&hellip;]</p>\n" } }]);
  assert.deepEqual(n, { kind: "news", source_id: 9111, title: "NDPC Mandates Impact Assessments", url: "https://ndpc.gov.ng/a-post/",
    excerpt: "The Commission said …", published_at: "2026-12-11T17:23:09.000Z" });
  assert.equal(parseNews([{ id: 1, date_gmt: "2026-01-01T00:00:00", link: "l", title: { rendered: "t" }, excerpt: { rendered: "Cut here [&hellip;]" } }])[0].excerpt, "Cut here…");
});

test("documents use the PDF address and a readable title; rows without an id or link are skipped", () => {
  const docs = parseDocuments([
    { id: 5457, date_gmt: "2025-12-04T17:41:21", title: { rendered: "Book_NDPAct_Yoruba" }, source_url: "https://ndpc.gov.ng/wp-content/uploads/2025/12/Book_NDPAct_Yoruba.pdf" },
    { id: 0, title: { rendered: "broken" }, source_url: "x" },
    { id: 7, title: { rendered: "no file" } },
  ]);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].title, "Book NDPAct Yoruba");
  assert.equal(docs[0].url, "https://ndpc.gov.ng/wp-content/uploads/2025/12/Book_NDPAct_Yoruba.pdf");
  assert.equal(docs[0].published_at, "2025-12-04T17:41:21.000Z");
});
