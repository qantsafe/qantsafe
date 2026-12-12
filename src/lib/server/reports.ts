import "server-only";
import { decodeEventLog } from "viem";
import { TOPIC_TRANSFER } from "@/config/chainfacts";
import { CONTRACTS, quorumOf, reportsLive } from "@/config/contracts";
import { REPORTS_ABI } from "@/lib/abi";
import { rpc } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { multicall } from "@/lib/server/live";
import { planWindows } from "@/lib/windows";
import { LOG_SPAN } from "@/config/chainfacts";

/* Reads of QsafeReports for the pages: reports, their notes (from events), reviewers and the contract's totals. */

export const STATUS = ["None", "Open", "Upheld", "Rejected", "Expired"] as const;
export type StatusName = (typeof STATUS)[number];

export type Report = {
  id: number;
  spender: string;
  reporter: string;
  disputer: string | null;
  filedAt: number;
  disputedAt: number;
  closedAt: number;
  upholdVotes: number;
  rejectVotes: number;
  status: StatusName;
  evidenceTx: string;
  /** Active reviewers counted when the report was filed (the contract's snapshot). */
  activeAtFiling: number;
  /** Votes one side needs: quorumOf(activeAtFiling), the same rule as QsafeReports.quorumFor. */
  quorum: number;
  note: string | null;
  disputeNote: string | null;
  reportTx: string | null;
};

type RawReport = { spender: string; reporter: string; disputer: string; filedAt: bigint; disputedAt: bigint; closedAt: bigint; upholdVotes: number; rejectVotes: number; status: number; evidenceTx: string };
const ZERO = "0x0000000000000000000000000000000000000000";

const toReport = (id: number, r: RawReport, activeAtFiling = 0): Report => ({
  id,
  spender: r.spender.toLowerCase(),
  reporter: r.reporter.toLowerCase(),
  disputer: r.disputer === ZERO ? null : r.disputer.toLowerCase(),
  filedAt: Number(r.filedAt),
  disputedAt: Number(r.disputedAt),
  closedAt: Number(r.closedAt),
  upholdVotes: Number(r.upholdVotes),
  rejectVotes: Number(r.rejectVotes),
  status: STATUS[r.status] ?? "None",
  evidenceTx: r.evidenceTx,
  activeAtFiling,
  quorum: quorumOf(activeAtFiling),
  note: null,
  disputeNote: null,
  reportTx: null,
});

export type ContractState = {
  live: boolean;
  address: string;
  bond: string;
  stake: string;
  /** Quorum a report filed now would get (currentQuorum on the contract). */
  quorum: number;
  /** Reviewers active right now (activeReviewerCount on the contract). */
  activeCount: number;
  reportCount: number;
  memberCount: number;
  reviewers: { address: string; role: number; activeFrom: number; exitAt: number }[];
  totals: { bonds: string; stakes: string; credit: string; burned: string };
};

export async function contractState(): Promise<ContractState> {
  if (!reportsLive()) return { live: false, address: "", bond: "0", stake: "0", quorum: 0, activeCount: 0, reportCount: 0, memberCount: 0, reviewers: [], totals: { bonds: "0", stakes: "0", credit: "0", burned: "0" } };
  const a = CONTRACTS.reports;
  const fns = ["BOND", "REVIEWER_STAKE", "currentQuorum", "reportCount", "memberCount", "reviewerCount", "totalBonds", "totalStakes", "totalCredit", "totalBurned", "activeReviewerCount"];
  const r = await multicall(fns.map((fn) => ({ target: a, abi: REPORTS_ABI, fn })));
  const v = (i: number) => (r[i].ok ? (r[i].value as bigint) : 0n);
  const n = Number(v(5));
  const addrs = await multicall(Array.from({ length: Math.min(n, 64) }, (_, i) => ({ target: a, abi: REPORTS_ABI, fn: "reviewerAt", args: [BigInt(i)] })));
  const list = addrs.filter((x) => x.ok).map((x) => String(x.value).toLowerCase());
  const roles = await multicall(list.map((x) => ({ target: a, abi: REPORTS_ABI, fn: "reviewers", args: [x] })));
  return {
    live: true,
    address: a,
    bond: v(0).toString(),
    stake: v(1).toString(),
    quorum: Number(v(2)),
    activeCount: Number(v(10)),
    reportCount: Number(v(3)),
    memberCount: Number(v(4)),
    reviewers: list.map((x, i) => {
      const t = roles[i].ok ? (roles[i].value as readonly [number, bigint, bigint, number, number, number]) : [0, 0n, 0n, 0, 0, 0];
      return { address: x, role: Number(t[0]), activeFrom: Number(t[1]), exitAt: Number(t[2]) };
    }),
    totals: { bonds: v(6).toString(), stakes: v(7).toString(), credit: v(8).toString(), burned: v(9).toString() },
  };
}

/** Notes and the filing transaction of each report, from the contract's own events (cached; events never change). */
async function notes(): Promise<Map<number, { note?: string; disputeNote?: string; tx?: string }>> {
  const out = new Map<number, { note?: string; disputeNote?: string; tx?: string }>();
  if (!reportsLive()) return out;
  const head = Number(BigInt(await rpc<string>("eth_blockNumber", [])));
  type L = { topics: string[]; data: string; transactionHash: string };
  for (const w of planWindows(CONTRACTS.deployBlock, head, LOG_SPAN)) {
    const key = `rlogs:${CONTRACTS.reports}:${w.from}:${w.to}`;
    let logs: L[] | null = null;
    const hit = head - w.to > 2000 ? await cacheGet(key) : null;
    if (hit) logs = JSON.parse(hit) as L[];
    else {
      logs = await rpc<L[]>("eth_getLogs", [{ address: CONTRACTS.reports, fromBlock: `0x${w.from.toString(16)}`, toBlock: `0x${w.to.toString(16)}` }]);
      if (head - w.to > 2000) await cacheSet(key, JSON.stringify(logs), 30 * 86_400);
    }
    for (const l of logs) {
      try {
        const d = decodeEventLog({ abi: REPORTS_ABI, data: l.data as `0x${string}`, topics: l.topics as [`0x${string}`] }) as unknown as { eventName: string; args: Record<string, unknown> };
        if (d.eventName === "Reported") out.set(Number(d.args.id), { ...out.get(Number(d.args.id)), note: String(d.args.note), tx: l.transactionHash });
        if (d.eventName === "Disputed") out.set(Number(d.args.id), { ...out.get(Number(d.args.id)), disputeNote: String(d.args.note) });
      } catch {
        // not ours
      }
    }
  }
  return out;
}

export async function listReports(limit = 100): Promise<Report[]> {
  if (!reportsLive()) return [];
  const [c] = await multicall([{ target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "reportCount" }]);
  const count = c.ok ? Number(c.value as bigint) : 0;
  // Report ids start at 0 (index in the contract's array); newest first.
  const ids = Array.from({ length: Math.min(count, limit) }, (_, i) => count - 1 - i);
  const res = await multicall(ids.flatMap((id) => [{ target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "getReport", args: [BigInt(id)] }, { target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "activeAtFiling", args: [BigInt(id)] }]));
  const n = await notes().catch(() => new Map());
  return ids.flatMap((id, i) => {
    const [g, a] = [res[2 * i], res[2 * i + 1]];
    if (!g.ok) return [];
    const r = toReport(id, g.value as RawReport, a.ok ? Number(a.value as bigint) : 0);
    const x = n.get(id);
    return [{ ...r, note: x?.note ?? null, disputeNote: x?.disputeNote ?? null, reportTx: x?.tx ?? null }];
  });
}

export async function getReport(id: number): Promise<Report | null> {
  if (!reportsLive() || !Number.isInteger(id) || id < 0) return null;
  const [r, a] = await multicall([
    { target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "getReport", args: [BigInt(id)] },
    { target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "activeAtFiling", args: [BigInt(id)] },
  ]);
  if (!r.ok) return null;
  const rep = toReport(id, r.value as RawReport, a.ok ? Number(a.value as bigint) : 0);
  if (rep.status === "None") return null;
  const n = (await notes().catch(() => new Map())).get(id);
  return { ...rep, note: n?.note ?? null, disputeNote: n?.disputeNote ?? null, reportTx: n?.tx ?? null };
}

export async function reportsFor(spender: string): Promise<Report[]> {
  if (!reportsLive()) return [];
  const [r] = await multicall([{ target: CONTRACTS.reports, abi: REPORTS_ABI, fn: "reportIdsOf", args: [spender, 0n, 50n] }]);
  if (!r.ok) return [];
  const ids = (r.value as readonly bigint[]).map(Number);
  return (await Promise.all(ids.map((id) => getReport(id)))).filter((x): x is Report => x !== null);
}

export type EvidenceCheck = { found: boolean; ok: boolean; status: string | null; transfers: number; relation: string[]; block: number | null; from: string | null; to: string | null };

/**
 * What the site checks about an evidence transaction before it offers to file a report (the contract cannot read receipts):
 * the transaction exists and succeeded, it moved tokens (ERC-20 Transfer logs), and the spender takes part in it (the call went to it, it sent the
 * call, it emitted a log, or tokens moved to it). The result is shown, not enforced:
 * reviewers decide.
 */
export async function checkEvidence(tx: string, spender: string): Promise<EvidenceCheck> {
  const s = spender.toLowerCase();
  type R = { status: string; blockNumber: string; from: string; to: string | null; logs: { address: string; topics: string[] }[] };
  const r = await rpc<R | null>("eth_getTransactionReceipt", [tx]);
  if (!r) return { found: false, ok: false, status: null, transfers: 0, relation: [], block: null, from: null, to: null };
  const transfers = r.logs.filter((l) => l.topics[0] === TOPIC_TRANSFER && l.topics.length === 3);
  const relation: string[] = [];
  if (r.to?.toLowerCase() === s) relation.push("the transaction was sent to the spender");
  if (r.from.toLowerCase() === s) relation.push("the spender sent the transaction");
  if (r.logs.some((l) => l.address.toLowerCase() === s)) relation.push("the spender emitted a log in it");
  if (transfers.some((l) => `0x${l.topics[2].slice(-40)}`.toLowerCase() === s)) relation.push("tokens moved to the spender");
  return {
    found: true,
    ok: r.status === "0x1",
    status: r.status === "0x1" ? "succeeded" : "reverted",
    transfers: transfers.length,
    relation,
    block: Number(BigInt(r.blockNumber)),
    from: r.from.toLowerCase(),
    to: r.to?.toLowerCase() ?? null,
  };
}
