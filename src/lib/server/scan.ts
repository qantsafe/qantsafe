import "server-only";
import { LOG_SPAN, PERMIT2, TOPIC_APPROVAL, TOPIC_P2_APPROVAL, TOPIC_P2_LOCKDOWN, TOPIC_P2_PERMIT } from "@/config/chainfacts";
import { mergeLatest, parseErc20, parsePermit2, type RawLog, type Seen } from "@/lib/approvals";
import { RpcError, rpc, rpcCapped } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { halve, isBusy, isSettled, isTooBig, planWindows, type Window } from "@/lib/windows";

/*
 * Log scans for one owner (every approval it gave) or one spender (owners that approved it), run in steps so a page can show
 * progress and a serverless function never runs long. The plan is deterministic from (subject, tokens, head): the browser sends
 * back the cursor and the head it got from the first step, and the server continues from there.
 *
 *   owner mode:   Permit2 logs with topics [any, owner]      (Approval, Permit, Lockdown; one address, 10M-block windows)
 *                 each token: [Approval, owner]               (one address, 10M-block windows)
 *   spender mode: Permit2 logs with topics [any, any, any, spender]
 *                 each token: [Approval, any, spender]
 *
 * Windows that end 2,000 blocks below the head never change and are cached for 30 days; the newest window for two minutes.
 * A window over the node's 10,000-log limit (or one that times out) is split in halves down to 500 blocks. A window that still
 * fails is reported as a gap, never silently skipped.
 */

export type Mode = "owner" | "spender";
export type Job = { address: string; topics: (string | null)[]; kind: "erc20" | "permit2"; from: number; to: number };
export type Gap = { address: string; from: number; to: number; reason: string };
export type StepResult = { head: number; total: number; next: number; done: boolean; busy: boolean; limited: boolean; seen: Seen[]; owners: OwnerHit[]; gaps: Gap[] };
export type OwnerHit = { owner: string; token: string; kind: "erc20" | "permit2"; block: number };

const P2_TOPICS = { approval: TOPIC_P2_APPROVAL, permit: TOPIC_P2_PERMIT, lockdown: TOPIC_P2_LOCKDOWN };
const topicOf = (a: string) => `0x${a.toLowerCase().slice(2).padStart(64, "0")}`;
const MAX_LOG_BYTES = 6_000_000;
/** Spender mode walks 1M-block windows (routers are dense) and stops early on the owner cap. */
export const SPENDER_SPAN = 1_000_000;

export function planJobs(mode: Mode, subject: string, tokens: string[], head: number, start = 0): Job[] {
  const t = topicOf(subject);
  const jobs: Job[] = [];
  const span = mode === "owner" ? LOG_SPAN : SPENDER_SPAN;
  const windows = planWindows(start, head, span);
  const list = [...new Set(tokens.map((x) => x.toLowerCase()))].sort();
  // Spender mode goes window by window across all tokens (newest first), so the newest approvers come first.
  if (mode === "spender") {
    for (const w of windows) {
      jobs.push({ address: PERMIT2, topics: [null, null, null, t], kind: "permit2", ...w });
      for (const token of list) jobs.push({ address: token, topics: [TOPIC_APPROVAL, null, t], kind: "erc20", ...w });
    }
    return jobs;
  }
  for (const w of windows) jobs.push({ address: PERMIT2, topics: [null, t], kind: "permit2", ...w });
  for (const token of list) for (const w of windows) jobs.push({ address: token, topics: [TOPIC_APPROVAL, t], kind: "erc20", ...w });
  return jobs;
}

class Busy extends Error {}

type Deps = { getLogs: (address: string, topics: (string | null)[], w: Window) => Promise<RawLog[]> };

const compact = (l: RawLog): RawLog => ({ address: l.address, topics: l.topics, data: l.data, blockNumber: l.blockNumber, logIndex: l.logIndex, transactionHash: l.transactionHash });

/** The real reader: official RPC (with the server's fallbacks), capped answer size, cache for finished windows. */
export function liveDeps(head: number): Deps {
  return {
    async getLogs(address, topics, w) {
      const key = `logs:v1:${address}:${topics.map((x) => x ?? "_").join(",")}:${w.from}:${w.to}`;
      const hit = await cacheGet(key);
      if (hit) return JSON.parse(hit) as RawLog[];
      try {
        const logs = await rpcCapped<RawLog[]>(
          "eth_getLogs",
          [{ address, topics, fromBlock: `0x${w.from.toString(16)}`, toBlock: `0x${w.to.toString(16)}` }],
          MAX_LOG_BYTES,
          () => new RpcError("response too large", true),
        );
        const small = logs.map(compact);
        const text = JSON.stringify(small);
        if (text.length < 1_500_000) await cacheSet(key, text, isSettled(w, head) ? 30 * 86_400 : 120);
        return small;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (isBusy(msg)) throw new Busy(msg);
        throw e;
      }
    },
  };
}

/**
 * Limits of one step, shared by every window read in it: wall-clock deadline, number of getLogs calls and bytes of logs taken.
 * Splitting a too-big window stops when any is reached.
 */
export type StepCtx = { deadline: number; calls: number; maxCalls: number; bytes: number; maxBytes: number };
export const STEP_LIMITS = { maxCalls: 60, maxBytes: 8_000_000 };

/** Thrown when a step limit is reached inside a job: the job is not finished and is read again by the next step. */
export class StepLimit extends Error {}

const spent = (ctx: StepCtx) => Date.now() >= ctx.deadline || ctx.calls >= ctx.maxCalls || ctx.bytes >= ctx.maxBytes;

/**
 * Reads one window, splitting it while the node says it is too big. Before every call the step limits are checked. When one
 * is reached: the first job of a step (`mustFinish`) records the unread window as a gap, so the cursor always moves forward;
 * any other job throws StepLimit and is retried by the next step (finished windows come from the cache).
 */
async function readWindow(deps: Deps, job: Job, w: Window, gaps: Gap[], out: RawLog[], ctx: StepCtx, mustFinish: boolean): Promise<void> {
  if (spent(ctx)) {
    if (!mustFinish) throw new StepLimit("step limit");
    gaps.push({ address: job.address, from: w.from, to: w.to, reason: "not read: time or size limit of one step" });
    return;
  }
  ctx.calls++;
  try {
    const logs = await deps.getLogs(job.address, job.topics, w);
    ctx.bytes += logs.reduce((n, l) => n + 200 + l.data.length + l.topics.length * 66, 0);
    out.push(...logs);
  } catch (e) {
    if (e instanceof Busy) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    const parts = isTooBig(msg) ? halve(w) : null;
    if (!parts) {
      gaps.push({ address: job.address, from: w.from, to: w.to, reason: msg.slice(0, 160) });
      return;
    }
    await readWindow(deps, job, parts[1], gaps, out, ctx, mustFinish);
    await readWindow(deps, job, parts[0], gaps, out, ctx, mustFinish);
  }
}

/** Turns logs of one job into approvals (owner mode) or approvers (spender mode). */
export function interpret(mode: Mode, subject: string, job: Job, logs: RawLog[]): { seen: Seen[]; owners: OwnerHit[] } {
  if (mode === "owner") {
    const seen = logs.map((l) => (job.kind === "permit2" ? parsePermit2(l, subject, P2_TOPICS) : parseErc20(l, subject))).filter((x): x is Seen => x !== null);
    return { seen: [...mergeLatest(new Map(), seen).values()], owners: [] };
  }
  const sp = topicOf(subject);
  const owners: OwnerHit[] = [];
  for (const l of logs) {
    if (job.kind === "erc20" && l.topics.length === 3 && l.topics[2]?.toLowerCase() === sp) {
      owners.push({ owner: `0x${l.topics[1].slice(-40)}`.toLowerCase(), token: l.address.toLowerCase(), kind: "erc20", block: Number(BigInt(l.blockNumber)) });
    } else if (job.kind === "permit2" && l.topics.length === 4 && l.topics[3]?.toLowerCase() === sp) {
      owners.push({ owner: `0x${l.topics[1].slice(-40)}`.toLowerCase(), token: `0x${l.topics[2].slice(-40)}`.toLowerCase(), kind: "permit2", block: Number(BigInt(l.blockNumber)) });
    }
  }
  return { seen: [], owners };
}

/** Runs jobs from `cursor` until the time budget or the job cap, `parallel` at a time. */
export async function runStep(
  mode: Mode,
  subject: string,
  jobs: Job[],
  cursor: number,
  head: number,
  deps: Deps,
  opts: { budgetMs?: number; maxJobs?: number; parallel?: number; maxCalls?: number; maxBytes?: number } = {},
): Promise<StepResult> {
  const budget = Date.now() + (opts.budgetMs ?? 8_000);
  const ctx: StepCtx = { deadline: budget, calls: 0, maxCalls: opts.maxCalls ?? STEP_LIMITS.maxCalls, bytes: 0, maxBytes: opts.maxBytes ?? STEP_LIMITS.maxBytes };
  const end = Math.min(jobs.length, cursor + (opts.maxJobs ?? 24));
  const seen = new Map<string, Seen>();
  const owners: OwnerHit[] = [];
  const gaps: Gap[] = [];
  let next = cursor;
  let busy = false;
  let stopped = false;
  const parallel = Math.max(1, opts.parallel ?? 3);
  // Jobs are taken in order; `next` only advances past a job once every job before it has finished, so a busy stop never
  // leaves a hole.
  const finished = new Set<number>();
  let take = cursor;
  const worker = async () => {
    while (!busy && !stopped && take < end && !spent(ctx)) {
      const i = take++;
      const job = jobs[i];
      const logs: RawLog[] = [];
      const jobGaps: Gap[] = [];
      try {
        await readWindow(deps, job, { from: job.from, to: job.to }, jobGaps, logs, ctx, i === cursor);
        gaps.push(...jobGaps);
      } catch (e) {
        if (e instanceof Busy) {
          busy = true;
          return;
        }
        if (e instanceof StepLimit) {
          stopped = true;
          return;
        }
        gaps.push({ address: job.address, from: job.from, to: job.to, reason: (e instanceof Error ? e.message : String(e)).slice(0, 160) });
      }
      const r = interpret(mode, subject, job, logs);
      mergeLatest(seen, r.seen);
      owners.push(...r.owners);
      finished.add(i);
      while (finished.has(next)) next++;
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  return { head, total: jobs.length, next, done: next >= jobs.length, busy, limited: stopped || (spent(ctx) && next < end), seen: [...seen.values()], owners, gaps };
}

export async function chainHead(): Promise<number> {
  return Number(BigInt(await rpc<string>("eth_blockNumber", [])));
}
