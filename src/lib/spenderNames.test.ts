import { test } from "node:test";
import assert from "node:assert/strict";
import { spenderNames } from "./spenderNames";
import { UNIVERSE_SPENDERS } from "@/config/universe.generated";

const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const OTHER = "0x1111111111111111111111111111111111111111";

test("a curated address keeps its curated label", () => {
  assert.deepEqual(spenderNames(PERMIT2, "Permit2"), { label: "Permit2", declaredName: "Permit2", nameClash: null, clashKind: null });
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

test("any listed name at an unknown address is a warning, template names included", () => {
  for (const name of ["NonfungiblePositionManager", "SwapRouter02", "UniswapV2Router02", "VaultV2", "AquaRouter", "RouteRacer", "Permit2"]) {
    const n = spenderNames(OTHER, name);
    assert.equal(n.nameClash, name, name);
    assert.equal(n.clashKind, "unknown", name);
  }
});

test("only an address in the known forks list gets the neutral clash", () => {
  const forks = [{ address: OTHER as `0x${string}`, protocol: "Example fork", source: "test" }];
  assert.equal(spenderNames(OTHER, "SwapRouter02", forks).clashKind, "known-fork");
  assert.equal(spenderNames(OTHER.toUpperCase().replace("0X", "0x"), "SwapRouter02", forks).clashKind, "known-fork");
  assert.equal(spenderNames("0x3333333333333333333333333333333333333333", "SwapRouter02", forks).clashKind, "unknown");
});

test("the curated address itself gets no clash, whatever name it publishes", () => {
  for (const s of UNIVERSE_SPENDERS.filter((x) => x.label)) {
    const n = spenderNames(s.address, s.label);
    assert.equal(n.label, s.label);
    assert.equal(n.nameClash, null);
    assert.equal(n.clashKind, null);
  }
});
