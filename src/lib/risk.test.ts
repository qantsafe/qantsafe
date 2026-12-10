import { test } from "node:test";
import assert from "node:assert/strict";
import { applyExceptions, RISK_RULES, SCORE_EXCEPTIONS, scoreRisk, usdValue } from "./risk";

const base = { unlimited: false, valueUsd: 0, holdsToken: false, ageDays: 1, spenderIsWallet: false, sourcePublished: true, reportsOpen: 0, reportsUpheld: 0 };

test("a fresh, limited, verified, unpriced-zero approval scores 0", () => {
  assert.deepEqual(scoreRisk(base), { score: 0, band: "low", hits: [] });
});

test("unlimited + $1,000 + old + wallet caps at 100 and is high", () => {
  const r = scoreRisk({ ...base, unlimited: true, valueUsd: 5000, ageDays: 200, spenderIsWallet: true });
  assert.equal(r.score, 85);
  assert.equal(r.band, "high");
  const capped = scoreRisk({ ...base, unlimited: true, valueUsd: 5000, ageDays: 200, spenderIsWallet: true, reportsUpheld: 1 });
  assert.equal(capped.score, 100);
});

test("value bands and the unpriced rule", () => {
  assert.equal(scoreRisk({ ...base, valueUsd: 100 }).score, 15);
  assert.equal(scoreRisk({ ...base, valueUsd: 99.99 }).score, 5);
  assert.equal(scoreRisk({ ...base, valueUsd: 0.5 }).score, 0);
  assert.equal(scoreRisk({ ...base, valueUsd: null, holdsToken: true }).score, 5);
  assert.equal(scoreRisk({ ...base, valueUsd: null, holdsToken: false }).score, 0);
});

test("no-source only applies to contracts, and only when checked", () => {
  assert.equal(scoreRisk({ ...base, sourcePublished: false }).score, 10);
  assert.equal(scoreRisk({ ...base, sourcePublished: null }).score, 0);
  assert.equal(scoreRisk({ ...base, spenderIsWallet: true, sourcePublished: false }).score, 20);
});

test("an upheld report outranks an open one, they do not add up", () => {
  assert.equal(scoreRisk({ ...base, reportsOpen: 2, reportsUpheld: 1 }).score, 30);
  assert.equal(scoreRisk({ ...base, reportsOpen: 1 }).score, 15);
});

test("bands at 25 and 50", () => {
  assert.equal(scoreRisk({ ...base, ageDays: 95, valueUsd: 150 }).band, "medium");
  assert.equal(scoreRisk({ ...base, unlimited: true, spenderIsWallet: true }).band, "high");
});

test("every rule has points and words", () => {
  for (const r of RISK_RULES) assert.ok(r.points > 0 && r.label && r.when);
});

test("usdValue keeps decimals right", () => {
  // 2.5 tokens with 18 decimals at $400.12345678 (8 decimals)
  const v = usdValue(25n * 10n ** 17n, 18, 40012345678n, 8);
  assert.ok(Math.abs(v - 1000.308641) < 1e-3);
  assert.equal(usdValue(0n, 18, 1n, 8), 0);
  // 6-decimal stablecoin
  assert.equal(usdValue(1_500_000n, 6, 100000000n, 8), 1.5);
});

test("an allowance fixed in the token's code scores 0 even when unlimited, and the exception is published", () => {
  const scored = scoreRisk({ unlimited: true, valueUsd: null, holdsToken: true, ageDays: 400, spenderIsWallet: false, sourcePublished: true, reportsOpen: 0, reportsUpheld: 0 });
  assert.ok(scored.score >= 30);
  assert.deepEqual(applyExceptions(scored, { fixedByToken: true }), { score: 0, band: "low", hits: [] });
  assert.deepEqual(applyExceptions(scored, { fixedByToken: false }), scored);
  assert.deepEqual(SCORE_EXCEPTIONS.map((e) => e.id), ["fixed-by-token", "age-unconfirmed"]);
});
