import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeFor, PRICED_SIZES, QUOTE_SIZE } from "./client-size.ts";

test("bands by departments only", () => {
  assert.equal(sizeFor(0), "small");
  assert.equal(sizeFor(1), "small");
  assert.equal(sizeFor(5), "small");
  assert.equal(sizeFor(6), "medium");
  assert.equal(sizeFor(10), "medium");
  assert.equal(sizeFor(11), "large");
  assert.equal(sizeFor(15), "large");
  assert.equal(sizeFor(16), "xlarge");
  assert.equal(sizeFor(400), "xlarge");
});

test("Extra Large is priced by quote, the rest have a set fee", () => {
  assert.equal(QUOTE_SIZE, "xlarge");
  assert.deepEqual(PRICED_SIZES.map(([k]) => k), ["small", "medium", "large"]);
});
