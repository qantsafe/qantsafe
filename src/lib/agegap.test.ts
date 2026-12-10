import { test } from "node:test";
import assert from "node:assert/strict";
import { ageUnconfirmed } from "./agegap";

const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const TOKEN = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";

test("a gap newer than the approval log of the same token leaves the age unconfirmed", () => {
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN, block: 100 }, [{ address: TOKEN, from: 150, to: 200 }]), true);
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN.toUpperCase().replace("0X", "0x"), block: 100 }, [{ address: TOKEN, from: 90, to: 120 }]), true);
});

test("gaps older than the log, or of another source, keep the age confirmed", () => {
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN, block: 500 }, [{ address: TOKEN, from: 0, to: 499 }]), false);
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN, block: 100 }, [{ address: OTHER, from: 150, to: 200 }]), false);
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN, block: 100 }, [{ address: PERMIT2, from: 150, to: 200 }]), false);
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN, block: 100 }, []), false);
});

test("Permit2 pairs look at Permit2 gaps, whatever the token", () => {
  assert.equal(ageUnconfirmed({ kind: "permit2", token: TOKEN, block: 100 }, [{ address: PERMIT2, from: 101, to: 300 }]), true);
  assert.equal(ageUnconfirmed({ kind: "permit2", token: TOKEN, block: 100 }, [{ address: TOKEN, from: 101, to: 300 }]), false);
});

test("a pair with no log found is unconfirmed whenever its source has a gap", () => {
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN }, [{ address: TOKEN, from: 0, to: 10 }]), true);
  assert.equal(ageUnconfirmed({ kind: "erc20", token: TOKEN }, []), false);
});
