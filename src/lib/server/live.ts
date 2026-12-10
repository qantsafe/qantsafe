import "server-only";
import { decodeFunctionResult, encodeFunctionData, type Abi } from "viem";
import { ETH_USD_FEED, MULTICALL3, PERMIT2 } from "@/config/chainfacts";
import { UNIVERSE_SPENDERS, UNIVERSE_TOKENS, type UniverseToken } from "@/config/universe.generated";
import { CONTRACTS, reportsLive } from "@/config/contracts";
import { ERC20_ABI, FEED_ABI, MULTICALL3_ABI, PERMIT2_ABI, REPORTS_ABI } from "@/lib/abi";
import { rpc, rpcBatch } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { spenderNames, type ClashKind } from "@/lib/spenderNames";

/*
 * Live reads at the latest block: allowances, balances, token metadata, Chainlink prices, spender code and reports. Every
 * number QantSafe shows about an approval comes from here at request time; logs only say which pairs to ask about.
 */

export type Call = { target: string; abi: Abi; fn: string; args?: readonly unknown[] };
type Out = { ok: boolean; value: unknown };

/** Many view calls through Multicall3.aggregate3 (allowFailure), in chunks. A failed or undecodable call is { ok: false }. */
export async function multicall(calls: Call[], chunk = 500): Promise<Out[]> {
  const out: Out[] = [];
  for (let i = 0; i < calls.length; i += chunk) {
    const part = calls.slice(i, i + chunk);
    const data = encodeFunctionData({
      abi: MULTICALL3_ABI,
      functionName: "aggregate3",
      args: [part.map((c) => ({ target: c.target as `0x${string}`, allowFailure: true, callData: encodeFunctionData({ abi: c.abi, functionName: c.fn, args: c.args ?? [] } as never) }))],
    });
    const raw = await rpc<`0x${string}`>("eth_call", [{ to: MULTICALL3, data, gas: "0x5f5e100" }, "latest"]);
    const res = decodeFunctionResult({ abi: MULTICALL3_ABI, functionName: "aggregate3", data: raw }) as readonly { success: boolean; returnData: `0x${string}` }[];
    part.forEach((c, k) => {
      const r = res[k];
      if (!r?.success || r.returnData === "0x") return out.push({ ok: false, value: null });
      try {
        out.push({ ok: true, value: decodeFunctionResult({ abi: c.abi, functionName: c.fn, data: r.returnData } as never) });
      } catch {
        out.push({ ok: false, value: null });
      }
    });
  }
  return out;
}

/** nameChecked: the symbol comes from the proven list in this repository (stock tokens by beacon, priced tokens); false = read live from the token contract, chosen by its deployer. */
export type TokenMeta = { address: string; symbol: string; name: string; decimals: number | null; kind: "stock" | "token"; feed: string | null; feedDescription: string | null; nameChecked: boolean };

const universeByAddr = new Map(UNIVERSE_TOKENS.map((t) => [t.address.toLowerCase(), t]));

/** Token metadata: proven list entries keep their stored identity; everything else is read live (and cached for a day). */
export async function tokenMeta(addresses: string[]): Promise<Map<string, TokenMeta>> {
  const out = new Map<string, TokenMeta>();
  const unknown: string[] = [];
  for (const a0 of new Set(addresses.map((a) => a.toLowerCase()))) {
    const u = universeByAddr.get(a0);
    if (u && u.symbol) out.set(a0, fromUniverse(u));
    else {
      const c = await cacheGet(`meta:${a0}`);
      if (c) out.set(a0, { ...(JSON.parse(c) as TokenMeta), nameChecked: false });
      else unknown.push(a0);
    }
  }
  if (unknown.length) {
    const calls: Call[] = unknown.flatMap((a) => [
      { target: a, abi: ERC20_ABI, fn: "symbol" },
      { target: a, abi: ERC20_ABI, fn: "name" },
      { target: a, abi: ERC20_ABI, fn: "decimals" },
    ]);
    const res = await multicall(calls);
    unknown.forEach((a, i) => {
      const sym = res[3 * i].ok ? String(res[3 * i].value).slice(0, 24) : "";
      const name = res[3 * i + 1].ok ? String(res[3 * i + 1].value).slice(0, 64) : "";
      const dec = res[3 * i + 2].ok ? Number(res[3 * i + 2].value) : null;
      const m: TokenMeta = { address: a, symbol: sym || "?", name: name || sym || "Unnamed token", decimals: dec !== null && dec <= 36 ? dec : null, kind: universeByAddr.get(a)?.kind ?? "token", feed: universeByAddr.get(a)?.feed ?? null, feedDescription: universeByAddr.get(a)?.feedDescription ?? null, nameChecked: false };
      out.set(a, m);
      void cacheSet(`meta:${a}`, JSON.stringify(m), 86_400);
    });
  }
  return out;
}

const fromUniverse = (u: UniverseToken): TokenMeta => ({ address: u.address.toLowerCase(), symbol: u.symbol, name: u.name, decimals: u.decimals, kind: u.kind, feed: u.feed, feedDescription: u.feedDescription, nameChecked: true });

export type Price = { feed: string; description: string; answer: string; decimals: number; updatedAt: number; readAt: number };

/** Chainlink prices for the given feeds (latestRoundData), plus ETH / USD. */
export async function prices(feeds: string[]): Promise<Map<string, Price>> {
  const list = [...new Set([ETH_USD_FEED, ...feeds].map((f) => f.toLowerCase()))];
  const res = await multicall(list.map((f) => ({ target: f, abi: FEED_ABI, fn: "latestRoundData" })));
  const readAt = Math.floor(Date.now() / 1000);
  const out = new Map<string, Price>();
  list.forEach((f, i) => {
    if (!res[i].ok) return;
    const v = res[i].value as readonly [bigint, bigint, bigint, bigint, bigint];
    if (v[1] <= 0n) return;
    const u = UNIVERSE_TOKENS.find((t) => t.feed?.toLowerCase() === f);
    out.set(f, { feed: f, description: u?.feedDescription ?? (f === ETH_USD_FEED ? "ETH / USD" : ""), answer: v[1].toString(), decimals: 8, updatedAt: Number(v[3]), readAt });
  });
  return out;
}

/** Balances of `owner` for each token (raw units); null when the call failed. */
export async function balances(owner: string, tokens: string[]): Promise<Map<string, bigint | null>> {
  const res = await multicall(tokens.map((t) => ({ target: t, abi: ERC20_ABI, fn: "balanceOf", args: [owner] })));
  return new Map(tokens.map((t, i) => [t.toLowerCase(), res[i].ok ? (res[i].value as bigint) : null]));
}

export type LivePair = { kind: "erc20" | "permit2"; token: string; spender: string };
export type LiveAllowance = LivePair & { amount: string; expiration: number; ok: boolean };

/** allowance() for ERC-20 pairs, Permit2.allowance() for Permit2 pairs, at the latest block. */
export async function allowances(owner: string, pairs: LivePair[]): Promise<LiveAllowance[]> {
  const calls: Call[] = pairs.map((p) =>
    p.kind === "erc20" ? { target: p.token, abi: ERC20_ABI, fn: "allowance", args: [owner, p.spender] } : { target: PERMIT2, abi: PERMIT2_ABI, fn: "allowance", args: [owner, p.token, p.spender] },
  );
  const res = await multicall(calls);
  return pairs.map((p, i) => {
    if (!res[i].ok) return { ...p, amount: "0", expiration: 0, ok: false };
    if (p.kind === "erc20") return { ...p, amount: (res[i].value as bigint).toString(), expiration: 0, ok: true };
    const v = res[i].value as readonly [bigint, number, number];
    return { ...p, amount: v[0].toString(), expiration: Number(v[1]), ok: true };
  });
}

/**
 * The quick pass: every listed token × every listed spender, ERC-20 and Permit2, read live in a few multicalls. Finds current
 * approvals to well-known spenders without any log; the log scan then adds spenders outside the list and the age of each.
 */
export async function quickMatrix(owner: string): Promise<LiveAllowance[]> {
  const pairs: LivePair[] = [];
  for (const t of UNIVERSE_TOKENS) {
    for (const s of UNIVERSE_SPENDERS) {
      pairs.push({ kind: "erc20", token: t.address.toLowerCase(), spender: s.address.toLowerCase() });
      if (s.address.toLowerCase() !== PERMIT2) pairs.push({ kind: "permit2", token: t.address.toLowerCase(), spender: s.address.toLowerCase() });
    }
  }
  const all = await allowances(owner, pairs);
  return all.filter((a) => a.ok && BigInt(a.amount) > 0n);
}

/** Unix time of each block (cached for a week; block times never change). */
export async function blockTimes(blocks: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const missing: number[] = [];
  for (const b of new Set(blocks)) {
    const c = await cacheGet(`bt:${b}`);
    if (c) out.set(b, Number(c));
    else missing.push(b);
  }
  for (let i = 0; i < missing.length; i += 40) {
    const part = missing.slice(i, i + 40);
    const res = await rpcBatch<{ timestamp: string } | null>(part.map((b) => ({ method: "eth_getBlockByNumber", params: [`0x${b.toString(16)}`, false] })));
    part.forEach((b, k) => {
      const ts = res[k]?.timestamp;
      if (ts) {
        out.set(b, Number(BigInt(ts)));
        void cacheSet(`bt:${b}`, String(Number(BigInt(ts))), 7 * 86_400);
      }
    });
  }
  return out;
}

/**
 * `label` is set only for curated spenders (address match in src/config/universe.generated.ts). `declaredName` is the contract
 * name its deployer published with the source, shown as "self-declared"; `nameClash` names the curated label it copies when the
 * address differs.
 */
export type SpenderFacts = { address: string; isContract: boolean; codeSize: number; declaredName: string | null; nameClash: string | null; clashKind: ClashKind | null; sourcePublished: boolean | null; sourceChecked: string; label: string | null; reports: ReportCounts | null };
export type ReportCounts = { total: number; open: number; upheld: number; rejected: number; expired: number };


/** Verified source on Sourcify (keyless), then Blockscout PRO when BLOCKSCOUT_API_KEY is set. Cached for a day. */
async function sourceOf(address: string): Promise<{ published: boolean | null; name: string | null; checked: string }> {
  const key = `src:${address}`;
  const c = await cacheGet(key);
  if (c) return JSON.parse(c);
  let published: boolean | null = null;
  let name: string | null = null;
  const checked: string[] = [];
  try {
    const ctrl = AbortSignal.timeout(5000);
    const r = await fetch(`https://sourcify.dev/server/v2/contract/4663/${address}?fields=compilation`, { signal: ctrl, cache: "no-store" });
    if (r.ok) {
      const j = (await r.json()) as { compilation?: { name?: string } };
      published = true;
      name = j.compilation?.name ?? null;
      checked.push("Sourcify");
    } else if (r.status === 404) {
      published = false;
      checked.push("Sourcify");
    }
  } catch {
    // not reachable: stays unknown
  }
  const key2 = process.env.BLOCKSCOUT_API_KEY;
  if (published !== true && key2) {
    try {
      const r = await fetch(`https://api.blockscout.com/4663/api/v2/smart-contracts/${address}`, { headers: { authorization: `Bearer ${key2}` }, signal: AbortSignal.timeout(5000), cache: "no-store" });
      if (r.ok) {
        const j = (await r.json()) as { is_verified?: boolean; name?: string };
        if (j.is_verified) {
          published = true;
          name = j.name ?? name;
        } else if (published === null) published = false;
        checked.push("Blockscout");
      } else if (r.status === 404) {
        if (published === null) published = false;
        checked.push("Blockscout");
      }
    } catch {
      // unknown
    }
  }
  const v = { published, name, checked: checked.join(" + ") || "not reachable" };
  if (published !== null) await cacheSet(key, JSON.stringify(v), 86_400);
  return v;
}

export async function reportCounts(spenders: string[]): Promise<Map<string, ReportCounts>> {
  const out = new Map<string, ReportCounts>();
  if (!reportsLive()) return out;
  const res = await multicall(spenders.map((s) => ({ target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "spenderSummary", args: [s] })));
  spenders.forEach((s, i) => {
    if (!res[i].ok) return;
    const v = res[i].value as { total: number; open: number; upheld: number; rejected: number; expired: number };
    out.set(s.toLowerCase(), { total: Number(v.total), open: Number(v.open), upheld: Number(v.upheld), rejected: Number(v.rejected), expired: Number(v.expired) });
  });
  return out;
}

export async function spenderFacts(spenders: string[]): Promise<Map<string, SpenderFacts>> {
  const list = [...new Set(spenders.map((s) => s.toLowerCase()))];
  const codes = await rpcBatch<string>(list.map((s) => ({ method: "eth_getCode", params: [s, "latest"] })));
  const reports = await reportCounts(list).catch(() => new Map<string, ReportCounts>());
  const out = new Map<string, SpenderFacts>();
  await Promise.all(
    list.map(async (s, i) => {
      const code = codes[i];
      const size = typeof code === "string" ? (code.length - 2) / 2 : -1;
      const isContract = size > 0;
      // EIP-7702 delegated wallets carry a 23-byte designator (0xef0100 + address): still a wallet, not a contract.
      const delegated = typeof code === "string" && code.toLowerCase().startsWith("0xef0100") && size === 23;
      const src = isContract && !delegated ? await sourceOf(s) : { published: null, name: null, checked: "not needed" };
      out.set(s, {
        address: s,
        isContract: isContract && !delegated,
        codeSize: size,
        ...spenderNames(s, src.name),
        sourcePublished: src.published,
        sourceChecked: src.checked,
        reports: reports.get(s) ?? null,
      });
    }),
  );
  return out;
}

export async function latestBlock(): Promise<{ number: number; timestamp: number }> {
  const b = await rpc<{ number: string; timestamp: string }>("eth_getBlockByNumber", ["latest", false]);
  return { number: Number(BigInt(b.number)), timestamp: Number(BigInt(b.timestamp)) };
}
