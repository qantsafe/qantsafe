import { test } from "node:test";
import assert from "node:assert/strict";
import abi from "@/lib/contracts/reports-abi.json";
import { FOUNDERS_AT_DEPLOY, MIN_QUORUM, quorumOf, reviewerPowers } from "@/config/contracts";
import { ERROR_WORDS } from "@/lib/client";

type Item = { type: string; name?: string; inputs?: { name: string; type: string }[] };
const items = abi as Item[];

test("quorumOf mirrors QsafeReports.quorumOf: majority of active reviewers, at least 2", () => {
  const want = [2, 2, 2, 2, 3, 3, 4, 4, 5];
  want.forEach((q, n) => assert.equal(quorumOf(n), q, `n=${n}`));
  assert.equal(MIN_QUORUM, 2);
  for (let n = 2; n < 200; n++) assert.ok(2 * quorumOf(n) > n, `strict majority at n=${n}`);
});

test("the contract has no fixed quorum and a three-argument constructor", () => {
  assert.equal(items.find((x) => x.type === "function" && x.name === "QUORUM"), undefined);
  const ctor = items.find((x) => x.type === "constructor");
  assert.deepEqual(ctor?.inputs?.map((i) => i.type), ["uint256", "uint256", "address[]"]);
  for (const fn of ["quorumOf", "quorumFor", "activeAtFiling", "activeReviewerCount", "currentQuorum", "canVoteOn", "R_NOT_IN_SNAPSHOT"]) {
    assert.ok(items.some((x) => x.type === "function" && x.name === fn), fn);
  }
});

test("every contract error has plain words", () => {
  for (const e of items.filter((x) => x.type === "error")) assert.ok(ERROR_WORDS[e.name!], e.name);
});

test("reviewer powers state today's threshold exactly and never a fixed quorum", () => {
  const text = reviewerPowers().join(" ");
  assert.equal(FOUNDERS_AT_DEPLOY, 3);
  assert.match(text, /With the 3 of them staked the quorum is 2/);
  assert.match(text, /3 of 4, 3 of 5/);
  assert.doesNotMatch(text, /QUORUM is fixed|any 2 of them/);
});
