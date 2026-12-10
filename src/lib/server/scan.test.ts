import { test } from "node:test";
import assert from "node:assert/strict";
import { planJobs, runStep } from "./scan";
import type { RawLog } from "@/lib/approvals";

const OWNER = "0x00000000000000000000000000000000000000aa";
const TOKEN = "0x00000000000000000000000000000000000000bb";
const HEAD = 29_999_999;

/** A node that always says "too many results": every window splits until the 500-block floor. */
const tooBig = (counter: { calls: number }) => ({
  async getLogs(): Promise<RawLog[]> {
    counter.calls++;
    throw new Error("too many results: more than 10000");
  },
});

test("splitting stops at the step's call cap: the first job records the rest as gaps, the cursor still moves", async () => {
  const c = { calls: 0 };
  const jobs = planJobs("owner", OWNER, [TOKEN], HEAD);
  const r = await runStep("owner", OWNER, jobs, 0, HEAD, tooBig(c), { budgetMs: 60_000, maxCalls: 25, parallel: 1 });
  assert.ok(c.calls <= 25, `calls ${c.calls}`);
  assert.equal(r.next, 1);
  assert.ok(r.gaps.some((g) => g.reason.startsWith("not read")));
  assert.equal(r.limited, true);
});

test("a later job that hits the cap is not finished: it is retried by the next step", async () => {
  const c = { calls: 0 };
  let n = 0;
  const deps = {
    async getLogs(): Promise<RawLog[]> {
      c.calls++;
      if (n++ === 0) return [];
      throw new Error("too many results: more than 10000");
    },
  };
  const jobs = planJobs("owner", OWNER, [TOKEN], HEAD);
  const r = await runStep("owner", OWNER, jobs, 0, HEAD, deps, { budgetMs: 60_000, maxCalls: 10, parallel: 1 });
  assert.equal(r.next, 1, "first job done, second resumed later");
  assert.ok(c.calls <= 10);
  assert.ok(!r.done);
});

test("the deadline stops splitting inside one job", async () => {
  const deps = {
    async getLogs(): Promise<RawLog[]> {
      await new Promise((res) => setTimeout(res, 15));
      throw new Error("too many results: more than 10000");
    },
  };
  const jobs = planJobs("owner", OWNER, [TOKEN], HEAD);
  const t0 = Date.now();
  const r = await runStep("owner", OWNER, jobs, 0, HEAD, deps, { budgetMs: 200, maxCalls: 10_000, parallel: 1 });
  assert.ok(Date.now() - t0 < 600, `took ${Date.now() - t0} ms`);
  assert.equal(r.next, 1);
});

test("the byte cap stops a step", async () => {
  const big: RawLog = { address: TOKEN, topics: ["0x" + "1".repeat(64)], data: "0x" + "0".repeat(20_000), blockNumber: "0x1", logIndex: "0x0", transactionHash: "0x" + "2".repeat(64) };
  const deps = { async getLogs(): Promise<RawLog[]> { return Array(50).fill(big); } };
  const jobs = planJobs("owner", OWNER, [TOKEN], HEAD);
  const r = await runStep("owner", OWNER, jobs, 0, HEAD, deps, { budgetMs: 60_000, maxCalls: 10_000, maxBytes: 2_000_000, parallel: 1, maxJobs: 100 });
  assert.ok(r.next < jobs.length);
  assert.equal(r.limited, true);
});
