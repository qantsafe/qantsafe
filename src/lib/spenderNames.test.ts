import { test } from "node:test";
import assert from "node:assert/strict";
import { spenderNames } from "./spenderNames";

const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const OTHER = "0x1111111111111111111111111111111111111111";

test("a curated address keeps its curated label", () => {
  assert.deepEqual(spenderNames(PERMIT2, "Permit2"), { label: "Permit2", declaredName: "Permit2", nameClash: null });
});

test("a published name never becomes a label", () => {
  const n = spenderNames(OTHER, "SomeRouter");
  assert.equal(n.label, null);
  assert.equal(n.declaredName, "SomeRouter");
  assert.equal(n.nameClash, null);
});

test("a published name that copies a curated label on another address is flagged", () => {
  for (const name of ["Permit2", "permit_2", "PERMIT2"]) {
    const n = spenderNames(OTHER, name);
    assert.equal(n.label, null);
    assert.equal(n.nameClash, "Permit2");
  }
});

test("generic proxy names are not flagged as copies", () => {
  assert.equal(spenderNames(OTHER, "ERC1967Proxy").nameClash, null);
  assert.equal(spenderNames(OTHER, "TransparentUpgradeableProxy").nameClash, null);
});
