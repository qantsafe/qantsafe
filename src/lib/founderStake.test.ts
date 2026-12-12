import { test } from "node:test";
import assert from "node:assert/strict";
import { founderStake } from "@/lib/founderStake";

const F = ["0x9F780863c52428239b397eA4FE5F1A6a39d2e955", "0x4B7ebB0615cfa7A698BabBC095c4598aaeEDCE32", "0xc31e43Ce0991c27C22aEC3Bc3A913c169c250CDF"];
const rev = (roles: number[]) => F.map((a, i) => ({ address: a.toLowerCase(), role: roles[i] }));

test("no founder staked: no quorum is reachable and the sentence says reports can only expire", () => {
  const s = founderStake(F, rev([1, 1, 1]), 0);
  assert.equal(s.staked, 0);
  assert.equal(s.total, 3);
  assert.equal(s.quorumNow, null);
  assert.match(s.sentence, /^0 of 3 founding reviewers \(team wallets\) staked, 0 active reviewers\./);
  assert.match(s.sentence, /can only expire after 30 days/);
});

test("one founder staked is still below the minimum quorum", () => {
  const s = founderStake(F, rev([3, 1, 1]), 1);
  assert.equal(s.staked, 1);
  assert.equal(s.quorumNow, null);
  assert.match(s.sentence, /1 active reviewer\./);
});

test("all three staked: quorum 2 of 3; outside members are not counted as founders", () => {
  const s = founderStake(F, [...rev([3, 3, 3]), { address: "0x1111111111111111111111111111111111111111", role: 3 }], 4);
  assert.equal(s.staked, 3);
  assert.equal(s.quorumNow, 3);
  assert.match(s.sentence, /needs 3 matching votes from those 4/);
  assert.equal(founderStake(F, rev([3, 3, 3]), 3).quorumNow, 2);
});

test("a leaving founder no longer counts as staked", () => {
  assert.equal(founderStake(F, rev([3, 4, 3]), 2).staked, 2);
});
