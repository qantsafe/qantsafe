import "server-only";
import { MAX_UINT160, PERMIT2 } from "@/config/chainfacts";
import { encodeFunctionData } from "viem";
import { ERC20_ABI } from "@/lib/abi";
import { rpcBatchAnswers } from "@/lib/feeds/rpc";
import { UNIVERSE_TOKENS } from "@/config/universe.generated";
import { applyExceptions, scoreRisk, UNLIMITED_FLOOR, usdValue, type RiskResult } from "@/lib/risk";
import { allowances, balances, blockTimes, latestBlock, prices, quickMatrix, spenderFacts, tokenMeta, type LivePair, type Price, type SpenderFacts, type TokenMeta } from "@/lib/server/live";

/** What the log scan learned about a pair (optional: pairs from the quick pass have no log yet). */
export type PairIn = LivePair & { block?: number; tx?: string; setAmount?: string; ageUnconfirmed?: boolean };

export type Row = {
  kind: "erc20" | "permit2";
  token: TokenMeta;
  spender: SpenderFacts;
  amount: string;
  unlimited: boolean;
  /** Permit2 expiration (unix seconds); 0 for ERC-20. */
  expiration: number;
  balance: string | null;
  /** min(allowance, balance), raw units. */
  reachable: string | null;
  valueUsd: number | null;
  price: Price | null;
  approvedBlock: number | null;
  approvedAt: number | null;
  approvedTx: string | null;
  /**
   * False when a block range of the same log source newer than the approval log could not be read: a newer approval may be
   * in it, so the age is shown as not confirmed and the age rules are not applied.
   */
  ageConfirmed: boolean;
  /** The live amount is below the amount the latest log set (it was spent from, or the token does not log spending). */
  changedSince: boolean;
  /**
   * The token's own code gives Permit2 an unlimited allowance that cannot be set to 0 (approve reverts with
   * Permit2AllowanceIsFixedAtInfinity, 0x3f68539a). Not revocable here; the risk sits in the Permit2 approvals of the token,
   * which are listed as their own rows.
   */
  fixedByToken: boolean;
  risk: RiskResult;
};

export type RowsAnswer = { block: number; blockTime: number; readAt: number; rows: Row[]; ethUsd: Price | null; heldTokens: string[] };

const UNIVERSE_FEED = new Map(UNIVERSE_TOKENS.map((t) => [t.address.toLowerCase(), t.feed]));

export async function buildRows(owner: string, input: PairIn[]): Promise<RowsAnswer> {
  const head = await latestBlock();
  const byKey = new Map<string, PairIn>();
  for (const p of input) byKey.set(`${p.kind}:${p.token}:${p.spender}`, p);
  const pairs = [...byKey.values()];
  const live = await allowances(owner, pairs);
  const active = live.filter((a) => a.ok && BigInt(a.amount) > 0n && !(a.kind === "permit2" && a.expiration !== 0 && a.expiration < head.timestamp));
  const tokens = [...new Set(active.map((a) => a.token))];
  const [meta, bal, facts] = await Promise.all([tokenMeta(tokens), balances(owner, tokens), spenderFacts(active.map((a) => a.spender))]);
  const feeds = [...new Set(tokens.map((t) => UNIVERSE_FEED.get(t)).filter((f): f is `0x${string}` => Boolean(f)))];
  const px = await prices(feeds);
  const fixed = await fixedPermit2(owner, active.filter((a) => a.kind === "erc20" && a.spender === PERMIT2).map((a) => a.token));
  const times = await blockTimes(active.map((a) => byKey.get(`${a.kind}:${a.token}:${a.spender}`)?.block).filter((b): b is number => typeof b === "number"));
  const rows: Row[] = active.map((a) => {
    const seen = byKey.get(`${a.kind}:${a.token}:${a.spender}`)!;
    const m = meta.get(a.token)!;
    const amount = BigInt(a.amount);
    const b = bal.get(a.token) ?? null;
    const reachable = b === null ? null : amount < b ? amount : b;
    const feed = m.feed?.toLowerCase();
    const price = feed ? (px.get(feed) ?? null) : null;
    const valueUsd = price && reachable !== null && m.decimals !== null ? usdValue(reachable, m.decimals, BigInt(price.answer), price.decimals) : null;
    const approvedAt = seen.block !== undefined ? (times.get(seen.block) ?? null) : null;
    const ageConfirmed = !seen.ageUnconfirmed;
    const ageDays = approvedAt && ageConfirmed ? Math.floor((head.timestamp - approvedAt) / 86_400) : null;
    const f = facts.get(a.spender)!;
    const unlimited = amount >= UNLIMITED_FLOOR || (a.kind === "permit2" && amount >= MAX_UINT160);
    const fixedByToken = a.kind === "erc20" && a.spender === PERMIT2 && fixed.has(a.token);
    const scored = scoreRisk({
      unlimited,
      valueUsd,
      holdsToken: (b ?? 0n) > 0n,
      ageDays,
      spenderIsWallet: !f.isContract,
      sourcePublished: f.isContract ? f.sourcePublished : null,
      reportsOpen: f.reports?.open ?? 0,
      reportsUpheld: f.reports?.upheld ?? 0,
    });
    const risk = applyExceptions(scored, { fixedByToken });
    return {
      kind: a.kind,
      token: m,
      spender: f,
      amount: a.amount,
      unlimited,
      expiration: a.expiration,
      balance: b === null ? null : b.toString(),
      reachable: reachable === null ? null : reachable.toString(),
      valueUsd,
      price,
      approvedBlock: seen.block ?? null,
      approvedAt,
      approvedTx: seen.tx ?? null,
      ageConfirmed,
      changedSince: seen.setAmount !== undefined && BigInt(seen.setAmount) > amount,
      fixedByToken,
      risk,
    };
  });
  rows.sort((x, y) => y.risk.score - x.risk.score || (y.valueUsd ?? -1) - (x.valueUsd ?? -1));
  const held = [...bal.entries()].filter(([, v]) => (v ?? 0n) > 0n).map(([k]) => k);
  return { block: head.number, blockTime: head.timestamp, readAt: Math.floor(Date.now() / 1000), rows, ethUsd: px.get("0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9") ?? null, heldTokens: held };
}

/** Quick pass: listed tokens × listed spenders, plus which listed tokens the owner holds (they get a full log scan). */
export async function quickPass(owner: string): Promise<{ pairs: PairIn[]; held: string[] }> {
  const [found, bal] = await Promise.all([quickMatrix(owner), balances(owner, UNIVERSE_TOKENS.map((t) => t.address.toLowerCase()))]);
  const held = [...bal.entries()].filter(([, v]) => (v ?? 0n) > 0n).map(([k]) => k);
  return { pairs: found.map((f) => ({ kind: f.kind, token: f.token, spender: f.spender })), held };
}

export const FIXED_AT_INFINITY = "0x3f68539a";

/** Tokens whose approve(Permit2, 0) from `owner` reverts with Permit2AllowanceIsFixedAtInfinity (one eth_call each, batched). */
async function fixedPermit2(owner: string, tokens: string[]): Promise<Set<string>> {
  if (!tokens.length) return new Set();
  const data = encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [PERMIT2, 0n] });
  const res = await rpcBatchAnswers(tokens.map((t) => ({ method: "eth_call", params: [{ from: owner, to: t, data }, "latest"] }))).catch(() => []);
  return new Set(tokens.filter((t, i) => { const r = res[i]; return r?.kind === "revert" && (r.data ?? "").toLowerCase().startsWith(FIXED_AT_INFINITY); }));
}
