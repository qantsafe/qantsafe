import "server-only";
import { TOPIC_APPROVAL } from "@/config/chainfacts";
import { TEAM_EXAMPLE_WALLET } from "@/config/contracts";
import { isAddress } from "@/config/brand";
import { UNIVERSE_TOKENS } from "@/config/universe.generated";
import { rpc, rpcBatch } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { allowances } from "@/lib/server/live";

export type Example = { address: string; source: "team" | "recent"; token: string | null; symbol: string | null; block: number | null; tx: string | null };

const PRICED = new Map(UNIVERSE_TOKENS.filter((t) => t.feed).map((t) => [t.address.toLowerCase(), t.symbol]));

/**
 * A real address to check with one click. The team's own wallet once the owner names it; until then an address picked from
 * the newest blocks: a plain wallet (no contract code) that set a non-zero approval on a priced token in the last ~5 minutes,
 * made few approvals in that span (a person, not a bot), and still has that allowance live. Nothing about it is judged here.
 */
export async function pickExample(): Promise<Example> {
  if (isAddress(TEAM_EXAMPLE_WALLET)) return { address: TEAM_EXAMPLE_WALLET.toLowerCase(), source: "team", token: null, symbol: null, block: null, tx: null };
  const hit = await cacheGet("example:v1");
  if (hit) return JSON.parse(hit) as Example;
  const head = Number(BigInt(await rpc<string>("eth_blockNumber", [])));
  type L = { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string };
  const getLogs = async (from: number, to: number): Promise<L[] | null> => {
    for (let i = 0; i < 3; i++) {
      try {
        return await rpc<L[]>("eth_getLogs", [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [TOPIC_APPROVAL] }]);
      } catch {
        await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
      }
    }
    return null;
  };
  // Newest 3,000 blocks first (about five minutes), then up to three older spans of the same size.
  for (let k = 0; k < 4; k++) {
    const to = head - k * 3_000;
    const logs = await getLogs(to - 2_999, to);
    if (!logs) continue;
    const found = await pickFrom(logs);
    if (found) {
      await cacheSet("example:v1", JSON.stringify(found), 600);
      return found;
    }
  }
  throw new Error("no example found in the newest blocks");
}

type Log = { address: string; topics: string[]; data: string; blockNumber: string; transactionHash: string };

async function pickFrom(logs: Log[]): Promise<Example | null> {
  const perOwner = new Map<string, Log[]>();
  for (const l of logs) {
    if (l.topics.length !== 3 || !/^0x0*[1-9a-f]/i.test(l.data)) continue;
    const o = `0x${l.topics[1].slice(-40)}`.toLowerCase();
    perOwner.set(o, [...(perOwner.get(o) ?? []), l]);
  }
  const candidates = [...perOwner.entries()]
    .filter(([, ls]) => ls.length <= 6 && ls.some((l) => PRICED.has(l.address.toLowerCase())))
    .sort((a, b) => Number(BigInt(b[1].at(-1)!.blockNumber) - BigInt(a[1].at(-1)!.blockNumber)))
    .slice(0, 12);
  if (!candidates.length) return null;
  const codes = await rpcBatch<string>(candidates.map(([o]) => ({ method: "eth_getCode", params: [o, "latest"] })));
  for (let i = 0; i < candidates.length; i++) {
    const code = codes[i] ?? "0x";
    const wallet = code === "0x" || (code.toLowerCase().startsWith("0xef0100") && code.length === 48);
    if (!wallet) continue;
    const [owner, ls] = candidates[i];
    const l = [...ls].reverse().find((x) => PRICED.has(x.address.toLowerCase()))!;
    const spender = `0x${l.topics[2].slice(-40)}`.toLowerCase();
    const [live] = await allowances(owner, [{ kind: "erc20", token: l.address.toLowerCase(), spender }]);
    if (!live.ok || BigInt(live.amount) === 0n) continue;
    return { address: owner, source: "recent", token: l.address.toLowerCase(), symbol: PRICED.get(l.address.toLowerCase()) ?? null, block: Number(BigInt(l.blockNumber)), tx: l.transactionHash };
  }
  return null;
}
