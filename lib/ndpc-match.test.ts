import { test } from "node:test";
import assert from "node:assert/strict";
import { findFilings, norm } from "./ndpc-match.ts";

const list = [
  { name: "JULIUS BERGER NIGERIA PLC (JULIUS BERGER)", year: "2025", ref: "a1" },
  { name: "INTERSWITCH LIMITED", year: "2025", ref: "a2" },
  { name: "Interswitch Financial Inclusion Services Ltd", year: "2025", ref: "a3" },
  { name: "Providus Bank Limited", year: "2025", ref: "a4" },
];

test("normalising drops case, suffixes and brackets", () => {
  assert.equal(norm("JULIUS BERGER NIGERIA PLC (JULIUS BERGER)"), "julius berger");
  assert.equal(norm("Interswitch Ltd."), "interswitch");
});

test("exact match first, then names containing every word", () => {
  const r = findFilings(list, "Interswitch Ltd");
  assert.deepEqual(r.map((x) => x.ref), ["a2", "a3"]);
  assert.equal(r[0].exact, true); assert.equal(r[1].exact, false);
  assert.equal(findFilings(list, "julius berger")[0].ref, "a1");
  assert.equal(findFilings(list, "Providus Bank")[0].ref, "a4");
  assert.deepEqual(findFilings(list, "Zenith Bank"), []);
  assert.deepEqual(findFilings(list, "   "), []);
});

import { matchDpco } from "./ndpc-match.ts";
const dpcos = [
  { name: "SYCHER CONSULTING LIMITED", status: "Active" },
  { name: "GOLDLEX SERVICES LIMITED", status: "Expired" },
  { name: "BUSINESS INTELLIGENCE TECHNOLOGIES LIMITED", status: "Expired" },
  { name: "BUSINESS INTELLIGENCE TECHNOLOGIES LTD", status: "Active" },
  { name: "AMSTEL TECH COMPLIANCE AND CONSULTING LTD", status: "Active" },
  { name: "DANOL PARTNERS & ASSOCIATES LP", status: "Active" },
];

test("a DPCO matches its NDPC listing whatever the case and suffix, preferring an Active licence", () => {
  assert.equal(matchDpco(dpcos, "Sycher Consulting Ltd").match?.name, "SYCHER CONSULTING LIMITED");
  assert.equal(matchDpco(dpcos, "sycher consulting").match?.status, "Active");
  assert.equal(matchDpco(dpcos, "Business Intelligence Technologies Limited").match?.status, "Active");
  assert.equal(matchDpco(dpcos, "Goldlex Services Limited").match?.status, "Expired");
  assert.equal(matchDpco(dpcos, "Amstel Tech Compliance & Consulting Limited").match?.name, "AMSTEL TECH COMPLIANCE AND CONSULTING LTD");
});

test("an unlisted name gets no match, with close listed names suggested", () => {
  let r = matchDpco(dpcos, "Sycher Consultng Ltd");
  assert.equal(r.match, null); assert.equal(r.close[0], "SYCHER CONSULTING LIMITED");
  r = matchDpco(dpcos, "Amstel Tech Consulting");
  assert.equal(r.match, null); assert.deepEqual(r.close, ["AMSTEL TECH COMPLIANCE AND CONSULTING LTD"]);
  r = matchDpco(dpcos, "Zenith Privacy Partners");
  assert.equal(r.match, null); assert.deepEqual(r.close, []);
  assert.deepEqual(matchDpco(dpcos, "  "), { match: null, close: [] });
});
