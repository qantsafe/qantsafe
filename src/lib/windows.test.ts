import { test } from "node:test";
import assert from "node:assert/strict";
import { halve, isBusy, isSettled, isTooBig, planWindows } from "./windows";

test("windows are aligned, cover the range exactly and come newest first", () => {
  const w = planWindows(0, 25_000_000);
  assert.deepEqual(w, [
    { from: 20_000_000, to: 25_000_000 },
    { from: 10_000_000, to: 19_999_999 },
    { from: 0, to: 9_999_999 },
  ]);
  const w2 = planWindows(12_345, 10_000_100, 10_000_000);
  assert.deepEqual(w2, [
    { from: 10_000_000, to: 10_000_100 },
    { from: 12_345, to: 9_999_999 },
  ]);
  assert.deepEqual(planWindows(5, 4), []);
});

test("every block is covered once", () => {
  const w = planWindows(3, 134_823_000).sort((a, b) => a.from - b.from);
  assert.equal(w[0].from, 3);
  for (let i = 1; i < w.length; i++) assert.equal(w[i].from, w[i - 1].to + 1);
  assert.equal(w.at(-1)!.to, 134_823_000);
  assert.ok(w.every((x) => x.to - x.from + 1 <= 10_000_000));
});

test("halving splits without gaps and stops at the minimum", () => {
  const [a, b] = halve({ from: 10, to: 1009 })!;
  assert.deepEqual(a, { from: 10, to: 509 });
  assert.deepEqual(b, { from: 510, to: 1009 });
  assert.equal(halve({ from: 0, to: 499 }), null);
});

test("error classes", () => {
  assert.ok(isTooBig("logs matched by query exceeds limit of 10000"));
  assert.ok(isTooBig("log query timed out"));
  assert.ok(!isTooBig("Too Many Requests"));
  assert.ok(isBusy("RPC 429: Too Many Requests"));
  assert.ok(isSettled({ from: 0, to: 100 }, 5000));
  assert.ok(!isSettled({ from: 0, to: 4000 }, 5000));
});
