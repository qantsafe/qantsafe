"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { encodeFunctionData, formatUnits } from "viem";
import { CHAIN, explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import { PERMIT2 } from "@/config/chainfacts";
import { ERC20_ABI, PERMIT2_ABI } from "@/lib/abi";
import { ageUnconfirmed } from "@/lib/agegap";
import { NOT_A_GUARANTEE } from "@/lib/risk";
import { rpcCall, waitForReceipt, explain } from "@/lib/client";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";

/*
 * The check of one address, in three passes, all visible on the page:
 *   1. quick: every listed token × listed spender read live (ERC-20 and Permit2) through Multicall3, plus which listed tokens
 *      the address holds;
 *   2. rows: live allowance, balance, value at Chainlink price, spender facts and score for what pass 1 found;
 *   3. log scan: Permit2 logs for every token, and Approval logs of each held/found/added token, in steps with progress; this
 *      adds spenders outside the list and the age of each approval, then the rows are read again.
 * Revoking happens from the visitor's own wallet, only when it is the checked address.
 */

type Kind = "erc20" | "permit2";
type PairIn = { kind: Kind; token: string; spender: string; block?: number; tx?: string; setAmount?: string; ageUnconfirmed?: boolean };
type Seen = { kind: Kind; token: string; spender: string; setAmount: string; expiration: number; block: number; logIndex: number; tx: string };
type Rule = { id: string; points: number; label: string; when: string };
type Row = {
  kind: Kind;
  token: { address: string; symbol: string; name: string; decimals: number | null; kind: "stock" | "token"; feed: string | null; feedDescription: string | null; nameChecked?: boolean };
  spender: { address: string; isContract: boolean; label: string | null; declaredName: string | null; nameClash: string | null; clashKind?: "known-fork" | "unknown" | null; sourcePublished: boolean | null; sourceChecked: string; reports: { total: number; open: number; upheld: number; rejected: number; expired: number } | null };
  amount: string;
  unlimited: boolean;
  expiration: number;
  balance: string | null;
  reachable: string | null;
  valueUsd: number | null;
  price: { description: string; updatedAt: number; readAt: number } | null;
  approvedBlock: number | null;
  approvedAt: number | null;
  approvedTx: string | null;
  ageConfirmed: boolean;
  changedSince: boolean;
  fixedByToken: boolean;
  risk: { score: number; band: "low" | "medium" | "high"; hits: Rule[] };
};
type RowsAnswer = { block: number; blockTime: number; readAt: number; rows: Row[]; ethUsd: { answer: string } | null; heldTokens: string[] };
type Gap = { address: string; from: number; to: number; reason: string };
type Step = { head: number; total: number; next: number; done: boolean; busy: boolean; limited: boolean; seen: Seen[]; gaps: Gap[] };

const key = (p: { kind: Kind; token: string; spender: string }) => `${p.kind}:${p.token.toLowerCase()}:${p.spender.toLowerCase()}`;
const isAddr = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status });
  return j;
}

/** Retries a read a few times while the chain's RPC is busy (429 / 503), then gives up with the last error. */
async function patiently<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (i + 1 >= tries || (status !== 429 && status !== 503)) throw e;
      await wait(2500 * (i + 1));
    }
  }
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status });
  return j;
}

function money(v: number | null): string {
  if (v === null) return "not priced";
  if (v === 0) return "$0";
  if (v < 0.01) return "< $0.01";
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 1000 ? 0 : 2 });
}

function amountText(r: Row): string {
  if (r.unlimited) return "Unlimited";
  if (r.token.decimals === null) return `${r.amount} raw units`;
  const n = Number(formatUnits(BigInt(r.amount), r.token.decimals));
  return `${n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 })} ${r.token.symbol}`;
}

function daysAgo(t: number | null, now: number): string {
  if (!t) return "date not found yet";
  const d = Math.floor((now - t) / 86_400);
  if (d <= 0) return "approved today";
  return `approved ${d} day${d === 1 ? "" : "s"} ago`;
}

type Phase = "quick" | "rows" | "scan" | "final" | "done" | "error";
type Preview = { lines: { label: string; gas: number | null; error: string | null }[]; gasPrice: bigint | null; calls: number };
type Queue = { label: string; state: "waiting" | "sent" | "done" | "failed"; hash?: string; error?: string }[];

export function AddressCheck({ owner }: { owner: string }) {
  const w = useWallet();
  const { open: openWallet } = useWalletModal();
  const [phase, setPhase] = useState<Phase>("quick");
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<RowsAnswer | null>(null);
  const [progress, setProgress] = useState({ next: 0, total: 0, logs: 0, waits: 0 });
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [tokens, setTokens] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [revokeNote, setRevokeNote] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const pairs = useRef(new Map<string, PairIn>());
  const gapsSeen = useRef<Gap[]>([]);
  const run = useRef(0);

  const readRows = useCallback(async () => {
    const list = [...pairs.current.values()].slice(0, 600).map((p) => ({ ...p, ageUnconfirmed: ageUnconfirmed(p, gapsSeen.current) }));
    const a = await patiently(() => postJson<RowsAnswer>("/api/allowances", { owner, pairs: list }));
    setAnswer(a);
    return a;
  }, [owner]);

  const scan = useCallback(
    async (tokenList: string[], id: number) => {
      setPhase("scan");
      let cursor = 0;
      let head: number | undefined;
      let logs = 0;
      let waits = 0;
      const gapList: Gap[] = [];
      for (;;) {
        if (run.current !== id) return;
        let s: Step;
        try {
          s = await postJson<Step>("/api/scan", { mode: "owner", subject: owner, tokens: tokenList, head, cursor });
        } catch (e) {
          const status = (e as { status?: number }).status;
          if ((status === 429 || status === 503) && waits < 30) {
            waits++;
            setProgress((p) => ({ ...p, waits }));
            await wait(4000);
            continue;
          }
          throw e;
        }
        head = s.head;
        for (const x of s.seen) {
          const k = key(x);
          const prev = pairs.current.get(k);
          if (!prev || prev.block === undefined || prev.block < x.block) pairs.current.set(k, { kind: x.kind, token: x.token, spender: x.spender, block: x.block, tx: x.tx, setAmount: x.setAmount });
          logs++;
        }
        gapList.push(...s.gaps);
        gapsSeen.current = [...gapList];
        cursor = s.next;
        setProgress({ next: s.next, total: s.total, logs, waits });
        setGaps([...gapList]);
        if (s.done) break;
        if (s.busy) {
          waits++;
          await wait(3500);
        }
      }
      if (run.current !== id) return;
      setPhase("final");
      await readRows();
      setPhase("done");
    },
    [owner, readRows],
  );

  const start = useCallback(
    async (added: string[] = []) => {
      const id = ++run.current;
      gapsSeen.current = [];
      setError(null);
      setPhase("quick");
      try {
        const q = await patiently(() => getJson<{ pairs: PairIn[]; held: string[] }>(`/api/quick?owner=${owner}`));
        for (const p of q.pairs) if (!pairs.current.has(key(p))) pairs.current.set(key(p), p);
        if (run.current !== id) return;
        setPhase("rows");
        await readRows();
        const list = [...new Set([...q.held, ...q.pairs.map((p) => p.token), ...added].map((t) => t.toLowerCase()))].slice(0, 80);
        setTokens(list);
        await scan(list, id);
      } catch (e) {
        if (run.current !== id) return;
        setError(e instanceof Error ? e.message : "The chain could not be reached.");
        setPhase("error");
      }
    },
    [owner, readRows, scan],
  );

  useEffect(() => {
    pairs.current = new Map();
    void Promise.resolve().then(() => start());
    return () => {
      run.current++;
    };
  }, [start]);

  const rows = answer?.rows ?? [];
  const now = answer?.blockTime ?? Math.floor(Date.now() / 1000);
  const totalValue = rows.reduce((n, r) => n + (r.valueUsd ?? 0), 0);
  const unpriced = rows.filter((r) => r.valueUsd === null).length;
  const bands = { high: rows.filter((r) => r.risk.band === "high").length, medium: rows.filter((r) => r.risk.band === "medium").length, low: rows.filter((r) => r.risk.band === "low").length };
  const isOwner = Boolean(w.address && w.address.toLowerCase() === owner.toLowerCase());
  const chosen = useMemo(() => rows.filter((r) => selected.has(key({ kind: r.kind, token: r.token.address, spender: r.spender.address }))), [rows, selected]);

  /** The calls a revoke of `list` sends: approve(spender, 0) per ERC-20 row, one Permit2 lockdown for all Permit2 rows. */
  function revokeCalls(list: Row[]) {
    const calls: { to: string; data: string; label: string }[] = [];
    for (const r of list.filter((x) => x.kind === "erc20")) {
      calls.push({ to: r.token.address, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [r.spender.address as `0x${string}`, 0n] }), label: `${r.token.symbol || shortAddress(r.token.address)} → ${r.spender.label ?? shortAddress(r.spender.address)}: approve 0` });
    }
    const p2 = list.filter((x) => x.kind === "permit2");
    if (p2.length) {
      calls.push({
        to: PERMIT2,
        data: encodeFunctionData({ abi: PERMIT2_ABI, functionName: "lockdown", args: [p2.map((r) => ({ token: r.token.address as `0x${string}`, spender: r.spender.address as `0x${string}` }))] }),
        label: `Permit2 lockdown of ${p2.length} pair${p2.length === 1 ? "" : "s"}`,
      });
    }
    return calls;
  }

  async function runPreview() {
    setPreviewing(true);
    setPreview(null);
    const calls = revokeCalls(chosen);
    const lines: Preview["lines"] = [];
    for (const c of calls) {
      try {
        const g = await rpcCall<string>("eth_estimateGas", [{ from: owner, to: c.to, data: c.data }, "latest"]);
        lines.push({ label: c.label, gas: Number(BigInt(g)), error: null });
      } catch (e) {
        lines.push({ label: c.label, gas: null, error: explain(e) });
      }
    }
    const gp = await rpcCall<string>("eth_gasPrice", []).then((x) => BigInt(x)).catch(() => null);
    setPreview({ lines, gasPrice: gp, calls: calls.length });
    setPreviewing(false);
  }

  async function revoke() {
    setRevokeNote(null);
    if (!w.address) return openWallet();
    if (!isOwner) return setRevokeNote("The connected wallet is not the checked address. Only the owner of an approval can revoke it.");
    if (!w.onChain) return setRevokeNote(`Switch the wallet to ${CHAIN.name} first (menu at the top right).`);
    const calls = revokeCalls(chosen);
    if (!calls.length) return;
    try {
      const batchId = calls.length > 1 ? await w.sendCalls(calls) : null;
      if (batchId) {
        setQueue([{ label: `${calls.length} calls in one wallet request (EIP-5792)`, state: "sent" }]);
        for (let i = 0; i < 100; i++) {
          await wait(2000);
          const s = await w.callsStatus(batchId).catch(() => null);
          if (s && s.state !== "pending") {
            setQueue([{ label: `${calls.length} calls in one wallet request (EIP-5792)`, state: s.state === "done" ? "done" : "failed", hash: s.hashes[0] }]);
            break;
          }
        }
      } else {
        const q: Queue = calls.map((c) => ({ label: c.label, state: "waiting" }));
        setQueue([...q]);
        for (let i = 0; i < calls.length; i++) {
          try {
            const hash = await w.sendTransaction({ to: calls[i].to, data: calls[i].data });
            q[i] = { ...q[i], state: "sent", hash };
            setQueue([...q]);
            const rc = await waitForReceipt(hash);
            q[i] = { ...q[i], state: rc.ok ? "done" : "failed" };
          } catch (e) {
            q[i] = { ...q[i], state: "failed", error: explain(e) };
            setQueue([...q]);
            break;
          }
          setQueue([...q]);
        }
      }
      setSelected(new Set());
      setPreview(null);
      await readRows();
    } catch (e) {
      setRevokeNote(explain(e));
    }
  }

  function addToken() {
    const t = extra.trim();
    if (!isAddr(t)) return setRevokeNote("Paste a token contract address (0x + 40 hex characters).");
    setExtra("");
    pairs.current = new Map(pairs.current);
    void start([...tokens, t.toLowerCase()]);
  }

  const pct = progress.total ? Math.round((progress.next / progress.total) * 100) : 0;
  const busyScan = phase === "quick" || phase === "rows" || phase === "scan" || phase === "final";

  return (
    <div className="grid gap-6">
      <section className="qs-panel grid gap-5 p-5 sm:p-7" data-testid="check-summary">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="qs-label">Checked address</p>
            <a href={explorerAddress(owner)} target="_blank" rel="noreferrer" className="qs-mono block text-[15px] [overflow-wrap:anywhere] hover:text-lime">
              {owner}
            </a>
          </div>
          <span className="qs-chip" data-tone={busyScan ? "amber" : phase === "error" ? "risk" : "lime"} data-testid="check-phase">
            {phase === "quick" ? "Reading listed pairs" : phase === "rows" ? "Reading live values" : phase === "scan" ? "Scanning approval logs" : phase === "final" ? "Reading again" : phase === "error" ? "Stopped" : "Check finished"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Approvals live now" value={answer ? String(rows.length) : "…"} />
          <Stat label="High / medium / low" value={answer ? `${bands.high} / ${bands.medium} / ${bands.low}` : "…"} />
          <Stat label="Reachable at Chainlink price" value={answer ? money(totalValue) : "…"} note={unpriced ? `${unpriced} not priced` : undefined} />
          <Stat label="Read at block" value={answer ? answer.block.toLocaleString("en-US") : "…"} />
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap justify-between gap-2 text-[13px] text-muted">
            <span data-testid="scan-progress">
              Log scan: {progress.next} of {progress.total || "…"} windows ({tokens.length} token{tokens.length === 1 ? "" : "s"} plus Permit2), {progress.logs} approval logs
              {progress.waits ? `, waited ${progress.waits}× for the RPC` : ""}
            </span>
            <span>{pct}%</span>
          </div>
          <div className="qs-progress" aria-hidden="true">
            <span style={{ width: `${phase === "done" ? 100 : pct}%` }} />
          </div>
        </div>
        {error ? (
          <div className="qs-alert flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void start(tokens)}>
              Try again
            </button>
          </div>
        ) : null}
        {gaps.length ? (
          <p className="qs-note" data-testid="scan-gaps">
            {gaps.length} block range{gaps.length === 1 ? "" : "s"} could not be read ({gaps.slice(0, 2).map((g) => `${shortAddress(g.address)} ${g.from}–${g.to}`).join(", ")}
            {gaps.length > 2 ? ", …" : ""}). Approvals set inside them are found by the quick pass only if token and spender are listed.
          </p>
        ) : null}
      </section>

      <section className="grid gap-3" aria-live="polite">
        {answer && rows.length === 0 && !busyScan ? (
          <div className="qs-panel p-6 text-muted" data-testid="no-rows">
            No live approvals found for this address in the coverage described below.
          </div>
        ) : null}
        {rows.length ? (
          <div className="qs-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
              <p className="text-[14px] text-muted">
                Sorted by score. {isOwner ? "Tick rows to preview or revoke them." : "Tick rows to preview what a revoke would cost the owner."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => setSelected(new Set(rows.filter((r) => r.risk.band !== "low" && !r.fixedByToken).map((r) => key({ kind: r.kind, token: r.token.address, spender: r.spender.address }))))}>
                  Tick medium and high
                </button>
                <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" disabled={!chosen.length || previewing} onClick={() => void runPreview()} data-testid="preview-revoke">
                  {previewing ? "Estimating…" : `Preview revoke (${chosen.length})`}
                </button>
                <button type="button" className="qs-btn qs-btn-sm" disabled={!chosen.length} onClick={() => void revoke()} data-testid="revoke">
                  {!w.address ? "Connect to revoke" : `Revoke (${chosen.length})`}
                </button>
              </div>
            </div>
            {revokeNote ? <p className="qs-alert m-4">{revokeNote}</p> : null}
            {preview ? <PreviewBox preview={preview} ethUsd={answer?.ethUsd?.answer ?? null} owner={owner} /> : null}
            {queue ? (
              <ol className="m-4 grid gap-1 text-[14px]" data-testid="revoke-queue">
                {queue.map((q, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2">
                    <span className="qs-chip" data-tone={q.state === "done" ? "lime" : q.state === "failed" ? "risk" : "amber"}>
                      {q.state}
                    </span>
                    <span>{q.label}</span>
                    {q.hash ? (
                      <a className="qs-link qs-mono text-[12.5px]" href={explorerTx(q.hash)} target="_blank" rel="noreferrer">
                        {shortAddress(q.hash, 10, 6)}
                      </a>
                    ) : null}
                    {q.error ? <span className="text-risk">{q.error}</span> : null}
                  </li>
                ))}
              </ol>
            ) : null}
            <div className="grid">
              {rows.map((r) => {
                const k = key({ kind: r.kind, token: r.token.address, spender: r.spender.address });
                const isOpen = open === k;
                return (
                  <div key={k} className="qs-row-in grid gap-3 border-b border-line p-4 last:border-b-0 md:grid-cols-[auto_minmax(0,1.3fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto] md:items-start" data-testid="approval-row">
                    <label className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        className="size-4 accent-[#ccff00]"
                        checked={selected.has(k)}
                        disabled={r.fixedByToken}
                        onChange={(e) => {
                          const s = new Set(selected);
                          if (e.target.checked) s.add(k);
                          else s.delete(k);
                          setSelected(s);
                        }}
                        aria-label={`Select ${r.token.symbol} approval`}
                      />
                      <span className="qs-score" data-band={r.risk.band} title={`Score ${r.risk.score} (${r.risk.band})`}>
                        {r.risk.score}
                      </span>
                    </label>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        <span className={r.token.nameChecked ? "[overflow-wrap:anywhere]" : "qs-mono text-[14px] [overflow-wrap:anywhere]"}>{r.token.symbol || shortAddress(r.token.address)}</span>
                        {r.token.nameChecked ? null : (
                          <a href={explorerAddress(r.token.address)} target="_blank" rel="noreferrer" className="qs-chip hover:text-ink" title={`Token ${r.token.address}`} data-testid="unchecked-name-chip">
                            name from the token contract, not checked · {shortAddress(r.token.address)}
                          </a>
                        )}
                        {r.token.kind === "stock" ? <span className="qs-chip">stock token</span> : null}
                        <span className="qs-chip">{r.kind === "permit2" ? "via Permit2" : "ERC-20 approve"}</span>
                        {r.fixedByToken ? (
                          <span className="qs-chip" title="approve(Permit2, 0) reverts with Permit2AllowanceIsFixedAtInfinity" data-testid="fixed-chip">
                            set in the token&apos;s code, not revocable
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-[13.5px] text-muted [overflow-wrap:anywhere]">
                        {amountText(r)} · {money(r.valueUsd)} reachable now
                      </p>
                      {r.kind === "permit2" && r.expiration ? <p className="text-[12.5px] text-faint">Permit2 expiry {new Date(r.expiration * 1000).toISOString().slice(0, 10)}</p> : null}
                    </div>
                    <div className="min-w-0">
                      <Link href={`/spender/${r.spender.address}`} className="qs-mono text-[13.5px] hover:text-lime [overflow-wrap:anywhere]">
                        {r.spender.label ? <span className="font-sans font-medium">{r.spender.label} </span> : null}
                        {shortAddress(r.spender.address)}
                      </Link>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {!r.spender.isContract ? <span className="qs-chip" data-tone="risk">wallet, no contract code</span> : null}
                        {r.spender.declaredName && !r.spender.label ? <span className="qs-chip" title="Name published with the source by whoever deployed the contract">self-declared name: {r.spender.declaredName}</span> : null}
                        {r.spender.nameClash && r.spender.clashKind === "known-fork" ? (
                          <span className="qs-chip" data-testid="name-template-chip" title="This address is on the curated list of known forks that keep this contract name">
                            common contract name; not the listed {r.spender.nameClash} address
                          </span>
                        ) : r.spender.nameClash ? (
                          <span className="qs-chip" data-tone="amber" data-testid="name-clash-chip">
                            self-declared name matches the listed {r.spender.nameClash}, but at a different address
                          </span>
                        ) : null}
                        {r.spender.isContract && r.spender.sourcePublished === false ? <span className="qs-chip" data-tone="amber">no public source found</span> : null}
                        {r.spender.reports?.open ? <span className="qs-chip" data-tone="amber">reported, not resolved ({r.spender.reports.open})</span> : null}
                        {r.spender.reports?.upheld ? <span className="qs-chip" data-tone="risk">report upheld by reviewers ({r.spender.reports.upheld})</span> : null}
                      </div>
                    </div>
                    <div className="text-[13.5px] text-muted">
                      {!r.ageConfirmed ? (
                        <span title="A block range newer than the approval log found for this pair could not be read, so a newer approval may exist" data-testid="age-unconfirmed">
                          age not confirmed (newer blocks not read)
                          {r.approvedTx ? (
                            <a href={explorerTx(r.approvedTx)} target="_blank" rel="noreferrer" className="block text-[12.5px] text-faint hover:text-ink">
                              latest log read: {daysAgo(r.approvedAt, now).replace("approved ", "")}
                            </a>
                          ) : null}
                        </span>
                      ) : r.approvedTx ? (
                        <a href={explorerTx(r.approvedTx)} target="_blank" rel="noreferrer" className="hover:text-ink">
                          {daysAgo(r.approvedAt, now)}
                        </a>
                      ) : (
                        <span>{phase === "done" ? "no approval log found in the scan" : daysAgo(null, now)}</span>
                      )}
                      {r.changedSince ? <p className="text-[12.5px] text-amber">allowance changed since (lower than the amount set)</p> : null}
                    </div>
                    <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost justify-self-start" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : k)}>
                      Why {r.risk.score}
                    </button>
                    {isOpen ? (
                      <div className="md:col-span-5">
                        <ul className="grid gap-1 rounded-xl border border-line p-3 text-[13.5px]">
                          {r.fixedByToken ? (
                            <li className="text-muted">
                              Scored 0: this token gives Permit2 an unlimited allowance in its own code and nobody can change it. What Permit2 lets others take from this token is in the Permit2 rows.
                            </li>
                          ) : r.risk.hits.length ? (
                            r.risk.hits.map((h) => (
                              <li key={h.id} className="flex gap-2">
                                <span className="qs-mono w-10 shrink-0 text-lime">+{h.points}</span>
                                <span>
                                  {h.label}: <span className="text-muted">{h.when}</span>
                                </span>
                              </li>
                            ))
                          ) : (
                            <li className="text-muted">No rule matched.</li>
                          )}
                          {r.price ? (
                            <li className="text-faint">
                              Price: Chainlink {r.price.description}, updated {new Date(r.price.updatedAt * 1000).toISOString().replace("T", " ").slice(0, 16)} UTC.
                            </li>
                          ) : null}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
        <p className="text-[13px] text-faint" data-testid="score-note">
          A score counts the rules on the How it works page and nothing else. A low score does not mean an approval cannot be misused. <span className="text-muted">{NOT_A_GUARANTEE}</span>{" "}
          <Link href="/docs#score" className="qs-link">
            Formula
          </Link>
        </p>
      </section>

      <section className="qs-panel grid gap-4 p-5 sm:p-7" id="coverage">
        <h2 className="qs-h3">What this check covered</h2>
        <ul className="qs-body grid list-disc gap-1.5 pl-5">
          <li>Every listed token against every listed spender, read live (the lists are on How it works).</li>
          <li>Permit2 approvals for any token, from Permit2&apos;s own logs over the whole chain history.</li>
          <li>ERC-20 approvals of {tokens.length} token{tokens.length === 1 ? "" : "s"}: listed tokens this address holds, tokens found above, and tokens you add below.</li>
          <li>Not covered: ERC-20 approvals of a token that is in none of those groups. Add its address to include it.</li>
        </ul>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className="qs-input" placeholder="Token address to add (0x…)" value={extra} onChange={(e) => setExtra(e.target.value)} aria-label="Token address to add" />
          <button type="button" className="qs-btn qs-btn-ghost" onClick={addToken} disabled={busyScan}>
            Add token and check again
          </button>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="qs-card p-4">
      <p className="qs-label">{label}</p>
      <p className="qs-mono mt-1 text-[22px] font-semibold">{value}</p>
      {note ? <p className="text-[12px] text-faint">{note}</p> : null}
    </div>
  );
}

function PreviewBox({ preview, ethUsd, owner }: { preview: Preview; ethUsd: string | null; owner: string }) {
  const gas = preview.lines.reduce((n, l) => n + (l.gas ?? 0), 0);
  const fee = preview.gasPrice !== null ? BigInt(gas) * preview.gasPrice : null;
  const eth = fee !== null ? Number(formatUnits(fee, 18)) : null;
  const usd = eth !== null && ethUsd ? (eth * Number(ethUsd)) / 1e8 : null;
  return (
    <div className="m-4 grid gap-2 rounded-xl border border-line2 p-4 text-[14px]" data-testid="preview-box">
      <p className="font-medium">Preview of the revoke, estimated by the chain from {shortAddress(owner)} (nothing was signed or sent)</p>
      <ul className="grid gap-1">
        {preview.lines.map((l, i) => (
          <li key={i} className="flex flex-wrap gap-2">
            <span className="qs-mono text-lime">{l.gas !== null ? `${l.gas.toLocaleString("en-US")} gas` : "refused"}</span>
            <span>{l.label}</span>
            {l.error ? <span className="text-risk">{l.error}</span> : null}
          </li>
        ))}
      </ul>
      <p className="text-muted">
        {preview.calls} call{preview.calls === 1 ? "" : "s"}: one wallet request when the wallet supports EIP-5792 batches, otherwise {preview.calls} confirmation{preview.calls === 1 ? "" : "s"}. Total{" "}
        {gas.toLocaleString("en-US")} gas{eth !== null ? `, about ${eth.toPrecision(2)} ETH at the current gas price` : ""}
        {usd !== null ? ` (${usd < 0.01 ? "< $0.01" : `$${usd.toFixed(2)}`})` : ""}.
      </p>
    </div>
  );
}
