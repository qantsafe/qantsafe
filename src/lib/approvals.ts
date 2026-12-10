import { MAX_UINT160 } from "@/config/chainfacts";

/*
 * Turns Approval / Permit2 logs of one owner into the latest known approval per (kind, token, spender). The live amount always
 * comes from allowance() at the latest block afterwards: some tokens do not emit Approval when transferFrom spends an allowance,
 * so a log's value is only the amount at the time it was set.
 */

export type Kind = "erc20" | "permit2";

export type RawLog = { address: string; topics: string[]; data: string; blockNumber: string; logIndex: string; transactionHash: string };

export type Seen = {
  kind: Kind;
  token: string;
  spender: string;
  /** Amount set by the latest log (ERC-20 value or Permit2 uint160 amount). */
  setAmount: string;
  /** Permit2 expiration (unix seconds) from the latest log; 0 for ERC-20. */
  expiration: number;
  block: number;
  logIndex: number;
  tx: string;
};

export const pairKey = (kind: Kind, token: string, spender: string) => `${kind}:${token.toLowerCase()}:${spender.toLowerCase()}`;
const addr = (topic: string) => `0x${topic.slice(-40)}`.toLowerCase();
const word = (data: string, i: number) => BigInt(`0x${data.slice(2 + 64 * i, 2 + 64 * (i + 1)) || "0"}`);

/** Parses an ERC-20 Approval log (3 topics). Null for anything else (ERC-721 approvals have 4 topics). */
export function parseErc20(log: RawLog, owner: string): Seen | null {
  if (log.topics.length !== 3 || addr(log.topics[1]) !== owner.toLowerCase()) return null;
  if (!/^0x[0-9a-fA-F]{64}$/.test(log.data)) return null;
  return {
    kind: "erc20",
    token: log.address.toLowerCase(),
    spender: addr(log.topics[2]),
    setAmount: BigInt(log.data).toString(),
    expiration: 0,
    block: Number(BigInt(log.blockNumber)),
    logIndex: Number(BigInt(log.logIndex)),
    tx: log.transactionHash,
  };
}

/** Parses a Permit2 Approval or Permit log (owner, token, spender indexed). Lockdown carries token/spender in data. */
export function parsePermit2(log: RawLog, owner: string, topics: { approval: string; permit: string; lockdown: string }): Seen | null {
  const t0 = log.topics[0]?.toLowerCase();
  if (addr(log.topics[1] ?? "0x") !== owner.toLowerCase()) return null;
  const base = { kind: "permit2" as const, block: Number(BigInt(log.blockNumber)), logIndex: Number(BigInt(log.logIndex)), tx: log.transactionHash };
  if ((t0 === topics.approval || t0 === topics.permit) && log.topics.length === 4) {
    return { ...base, token: addr(log.topics[2]), spender: addr(log.topics[3]), setAmount: (word(log.data, 0) & MAX_UINT160).toString(), expiration: Number(word(log.data, 1)) };
  }
  if (t0 === topics.lockdown && log.topics.length === 2) {
    return { ...base, token: addr(`0x${log.data.slice(2, 66)}`), spender: addr(`0x${log.data.slice(66, 130)}`), setAmount: "0", expiration: 0 };
  }
  return null;
}

/** Keeps the latest log per pair (block, then log index). */
export function mergeLatest(into: Map<string, Seen>, items: (Seen | null)[]): Map<string, Seen> {
  for (const s of items) {
    if (!s) continue;
    const k = pairKey(s.kind, s.token, s.spender);
    const prev = into.get(k);
    if (!prev || s.block > prev.block || (s.block === prev.block && s.logIndex > prev.logIndex)) into.set(k, s);
  }
  return into;
}
