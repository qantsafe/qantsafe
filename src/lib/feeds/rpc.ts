import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { CHAIN, serverRpc } from "@/config/brand";
import { readCappedResponse } from "@/lib/server/capped";

/*
 * JSON-RPC reads against Robinhood Chain from the server. The configured
 * endpoint is tried first, then the public fallback. Reads only: nothing here
 * signs or sends a transaction.
 */

/**
 * A local test chain (an anvil fork) fetches the real chain's state on first touch, one request at a time, so its first
 * answers can take far longer than a live node's: give it 45 s instead of the live timeout.
 */
const timeoutFor = (url: string, live: number) => (isLocal(url) ? 45_000 : live);
const isLocal = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);
// A local test chain (anvil) must never fall back to mainnet endpoints: answers from two chains would mix.
const endpoints = () => {
  const pin = pinned.getStore();
  if (pin) return [pin.url];
  return isLocal(serverRpc()) ? [serverRpc()] : [serverRpc(), CHAIN.fallbackRpc, CHAIN.spareRpc].filter((url, i, all) => all.indexOf(url) === i);
};

/**
 * A read at a past block needs a node that still keeps that block's state (the official RPC keeps only recent state). Inside
 * withEndpoint() every read goes to that one endpoint, and batches are cut to the size it accepts (a free plan may allow 3).
 */
export type Pin = { url: string; batchMax: number };
const pinned = new AsyncLocalStorage<Pin>();
export const withEndpoint = <T>(pin: Pin, fn: () => Promise<T>) => pinned.run(pin, fn);

/** Runs a batch in pieces of the pinned endpoint's size, a few at a time; null when no pin applies. */
async function inPieces<T>(calls: { method: string; params: unknown[] }[], run: (part: { method: string; params: unknown[] }[]) => Promise<T[]>): Promise<T[] | null> {
  const pin = pinned.getStore();
  if (!pin || calls.length <= pin.batchMax) return null;
  const parts: { method: string; params: unknown[] }[][] = [];
  for (let i = 0; i < calls.length; i += pin.batchMax) parts.push(calls.slice(i, i + pin.batchMax));
  const out: T[][] = new Array(parts.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, parts.length) }, async () => {
      while (next < parts.length) {
        const k = next++;
        out[k] = await run(parts[k]);
      }
    }),
  );
  return out.flat();
}
let preferred = 0;

export class RpcError extends Error {
  constructor(message: string, readonly revert = false, readonly data: string | null = null, readonly status = 0) {
    super(message);
  }
}

/** The official RPC answers bursts with HTTP 429; the same endpoint is asked again after these pauses (ms). */
const BUSY_RETRIES = [500, 1500, 3500];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Largest upstream answer any server read accepts; the stream is aborted past it. */
export const MAX_RESPONSE_BYTES = 2_000_000;

async function post(url: string, body: unknown) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutFor(url, 7_000));
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: ctrl.signal });
    if (!res.ok || !res.body) {
      // Keep the node's own words (a refused range, a rate limit) instead of a bare status code.
      const t = res.body ? await readCappedResponse(res, 4_000).catch(() => null) : null;
      let m = "";
      try {
        m = (JSON.parse(t ?? "") as { error?: { message?: string } }).error?.message ?? "";
      } catch {
        // not JSON
      }
      throw new RpcError(`RPC ${res.status}${m ? `: ${m.slice(0, 200)}` : ""}`, false, null, res.status);
    }
    const text = await readCappedResponse(res, MAX_RESPONSE_BYTES);
    if (text === null) {
      ctrl.abort();
      // Final: the same query is just as large on any endpoint.
      throw new RpcError("Upstream response too large.", true);
    }
    const parsed = JSON.parse(text);
    // Some nodes say "busy" inside a 200 answer ({"error":{"code":429}}): treat it like an HTTP 429 so it is retried.
    if (isBusyBody(parsed)) throw new RpcError("RPC 429: Too Many Requests", false, null, 429);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

/** A JSON-RPC answer whose error is a rate limit (code 429 or "too many requests"). */
export function isBusyBody(body: unknown): boolean {
  const e = (body as { error?: { code?: number; message?: string } } | null)?.error;
  return Boolean(e && (e.code === 429 || /too many requests/i.test(e.message ?? "")));
}

/** post() that asks the same endpoint again when it answers 429 (busy), before the caller moves to the next one. */
async function postPatient(url: string, body: unknown) {
  for (let k = 0; ; k++) {
    try {
      return await post(url, body);
    } catch (e) {
      if (!(e instanceof RpcError && e.status === 429) || k >= BUSY_RETRIES.length) throw e;
      await sleep(BUSY_RETRIES[k] + Math.floor(Math.random() * 200));
    }
  }
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const list = endpoints();
  let last: unknown;
  let busy: RpcError | undefined;
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    try {
      const body = (await postPatient(list[i], { jsonrpc: "2.0", id: 1, method, params })) as {
        result?: T;
        error?: { message: string; code?: number; data?: unknown };
      };
      if (body.error) {
        const data = typeof body.error.data === "string" && /^0x[0-9a-fA-F]*$/.test(body.error.data) ? body.error.data.slice(0, 2_000) : null;
        // A revert is an answer, not an outage: do not try the next endpoint. The same goes for a
        // transaction the node refused (nonce, funds, fee): retrying elsewhere cannot change that.
        if (/revert/i.test(body.error.message) || body.error.code === 3) throw new RpcError(body.error.message, true, data);
        if (method === "eth_sendRawTransaction" || method === "eth_estimateGas") throw new RpcError(body.error.message, true, data);
        throw new RpcError(body.error.message);
      }
      preferred = i;
      return body.result as T;
    } catch (error) {
      if (error instanceof RpcError && error.revert) throw error;
      if (error instanceof RpcError && error.status === 429) busy ??= error;
      last = error;
    }
  }
  // A busy main endpoint says more than a fallback's plan refusal: the caller should wait, not shrink its query.
  throw busy ?? last;
}

export async function rpcBatch<T>(calls: { method: string; params: unknown[] }[]): Promise<(T | null)[]> {
  if (calls.length === 0) return [];
  const pieces = await inPieces(calls, (part) => rpcBatch<T>(part));
  if (pieces) return pieces;
  const list = endpoints();
  let last: unknown;
  let busy: RpcError | undefined;
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    try {
      const body = (await postPatient(
        list[i],
        calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })),
      )) as { id: number; result?: T; error?: unknown }[];
      if (!Array.isArray(body)) throw new RpcError("batch unsupported");
      preferred = i;
      const out: (T | null)[] = calls.map(() => null);
      for (const entry of body) if (!entry.error && entry.result !== undefined) out[entry.id] = entry.result;
      return out;
    } catch (error) {
      if (error instanceof RpcError && error.revert) throw error;
      if (error instanceof RpcError && error.status === 429) busy ??= error;
      last = error;
    }
  }
  // A busy main endpoint says more than a fallback's plan refusal: the caller should wait, not shrink its query.
  throw busy ?? last;
}

export type BatchAnswer = { kind: "ok"; result: unknown } | { kind: "revert"; data?: string } | { kind: "failed" };

/**
 * A batch where each entry says what happened to it: answered, reverted, or failed for some other reason (a rate limit, an
 * outage). Checks that must not mistake an outage for "this function does not exist" read this.
 */
export async function rpcBatchAnswers(calls: { method: string; params: unknown[] }[]): Promise<BatchAnswer[]> {
  if (calls.length === 0) return [];
  const pieces = await inPieces(calls, (part) => rpcBatchAnswers(part));
  if (pieces) return pieces;
  const list = endpoints();
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    try {
      const body = (await postPatient(
        list[i],
        calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })),
      )) as { id: number; result?: unknown; error?: { message?: string; code?: number; data?: unknown } }[];
      if (!Array.isArray(body)) continue;
      preferred = i;
      const out: BatchAnswer[] = calls.map(() => ({ kind: "failed" }));
      for (const e of body) {
        if (typeof e.id !== "number" || e.id < 0 || e.id >= calls.length) continue;
        if (e.error) out[e.id] = /revert/i.test(e.error.message ?? "") || e.error.code === 3 ? { kind: "revert", data: typeof e.error.data === "string" ? e.error.data : undefined } : { kind: "failed" };
        else if (e.result !== undefined) out[e.id] = { kind: "ok", result: e.result };
      }
      return out;
    } catch {
      // Next endpoint.
    }
  }
  return calls.map(() => ({ kind: "failed" }));
}

export const ethCall = (to: string, data: string) => rpc<string>("eth_call", [{ to, data }, "latest"]);

/** Splits an ABI result into 32-byte words. */
export function words(hex: string) {
  const body = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out: string[] = [];
  for (let i = 0; i + 64 <= body.length; i += 64) out.push(body.slice(i, i + 64));
  return out;
}

/** Two's-complement signed integer from a 32-byte word. */
export function signed(word: string) {
  const v = BigInt(`0x${word}`);
  return v >= 1n << 255n ? v - (1n << 256n) : v;
}

export const uint = (word: string) => BigInt(`0x${word}`);
export const pad = (n: number | bigint) => BigInt(n).toString(16).padStart(64, "0");

/**
 * A read whose answer may not exceed `maxBytes`: the body is streamed and the request aborted past the
 * limit, so a spammed log range is never buffered whole. Throws `onTooLarge()` in that case.
 */
export async function rpcCapped<T>(method: string, params: unknown[], maxBytes: number, onTooLarge: () => Error): Promise<T> {
  const list = endpoints();
  let last: unknown;
  let busy = 0;
  let busyErr: RpcError | undefined;
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutFor(list[i], 10_000));
    try {
      const res = await fetch(list[i], {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!res.body) throw new RpcError(`RPC ${res.status}`);
      if (res.status === 429 && busy < BUSY_RETRIES.length) {
        await res.body.cancel().catch(() => undefined);
        await sleep(BUSY_RETRIES[busy++] + Math.floor(Math.random() * 200));
        n--; // same endpoint again
        continue;
      }
      if (!res.ok) {
        // Some nodes answer a refused query with HTTP 400 and a JSON-RPC error body: keep its message.
        const t = await readCappedResponse(res, 4_000).catch(() => null);
        let m = `RPC ${res.status}`;
        try {
          m = (JSON.parse(t ?? "") as { error?: { message?: string } }).error?.message ?? m;
        } catch {
          // not JSON
        }
        throw new RpcError(res.status === 429 ? `RPC 429: ${m}` : m, /range|limit|results|exceed|spans/i.test(m) && !/plan|personal token|archive/i.test(m), null, res.status);
      }
      const text = await readCappedResponse(res, maxBytes);
      if (text === null) {
        ctrl.abort();
        throw onTooLarge();
      }
      const body = JSON.parse(text) as { result?: T; error?: { message: string } };
      if (isBusyBody(body) && busy < BUSY_RETRIES.length) {
        await sleep(BUSY_RETRIES[busy++] + Math.floor(Math.random() * 200));
        n--; // same endpoint again
        continue;
      }
      if (isBusyBody(body)) throw new RpcError("RPC 429: Too Many Requests", false, null, 429);
      // A refusal about the query (too many logs, span over the node's limit) is final; a refusal that only
      // reflects one provider's plan is not, so the next endpoint is tried.
      if (body.error) throw new RpcError(body.error.message, /range|limit|results|exceed|spans/i.test(body.error.message) && !/plan|personal token|archive/i.test(body.error.message));
      preferred = i;
      return body.result as T;
    } catch (error) {
      // "Too large" and range refusals are answers about this query: do not retry them elsewhere.
      if (error instanceof RpcError ? error.revert : !(error instanceof SyntaxError || (error instanceof Error && (error.name === "AbortError" || error.name === "TypeError")))) throw error;
      if (error instanceof RpcError && error.status === 429) busyErr ??= error;
      last = error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw busyErr ?? last;
}
