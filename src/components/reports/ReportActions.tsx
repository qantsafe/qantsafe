"use client";

import { useEffect, useState } from "react";
import { encodeFunctionData, formatEther } from "viem";
import { CHAIN, explorerTx, shortAddress } from "@/config/brand";
import { REPORTS_ABI } from "@/lib/abi";
import { explain, read, waitForReceipt } from "@/lib/client";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";

/*
 * Writes to QsafeReports from the visitor's wallet. Before the wallet opens, the contract's own non-reverting preview view
 * (previewReport / previewDispute / previewVote / previewResolve) is read, and its reason bits are shown in words.
 */

const REASONS: [number, string][] = [
  [1, "the amount sent is not exactly the bond"],
  [2, "the spender address is empty"],
  [4, "the evidence transaction hash is empty"],
  [8, "there is no report with this number"],
  [16, "the report is already closed"],
  [32, "the report already has a dispute"],
  [64, "the 72-hour dispute window has passed"],
  [128, "the reporter cannot dispute their own report"],
  [256, "this wallet is not an active reviewer"],
  [512, "a reporter or disputer cannot vote on their own report"],
  [1024, "this wallet has already voted on this report"],
  [2048, "the 72-hour review wait has not passed"],
  [4096, "neither side has a quorum of reviewer votes yet"],
  [8192, "this wallet was not an active reviewer when the report was filed, so it does not vote on it"],
];

export const reasonWords = (bits: bigint) =>
  REASONS.filter(([b]) => (bits & BigInt(b)) !== 0n)
    .map(([, t]) => t)
    .join("; ");

type Tx = { state: "idle" | "checking" | "wallet" | "mining" | "done" | "failed"; hash?: string; msg?: string };

function useSend() {
  const w = useWallet();
  const { open } = useWalletModal();
  const [tx, setTx] = useState<Tx>({ state: "idle" });
  async function send(to: string, data: `0x${string}`, value: bigint, preview?: () => Promise<bigint>) {
    if (!w.address) return open();
    if (!w.onChain) return setTx({ state: "failed", msg: `Switch the wallet to ${CHAIN.name} first.` });
    try {
      setTx({ state: "checking" });
      if (preview) {
        const bits = await preview();
        if (bits !== 0n) return setTx({ state: "failed", msg: `The contract would refuse: ${reasonWords(bits)}.` });
      }
      setTx({ state: "wallet" });
      const hash = await w.sendTransaction({ to, data, value });
      setTx({ state: "mining", hash });
      const r = await waitForReceipt(hash);
      setTx({ state: r.ok ? "done" : "failed", hash, msg: r.ok ? undefined : "The transaction reverted." });
      if (r.ok) setTimeout(() => window.location.reload(), 1500);
    } catch (e) {
      setTx({ state: "failed", msg: explain(e) });
    }
  }
  return { w, tx, send };
}

function TxLine({ tx }: { tx: Tx }) {
  if (tx.state === "idle") return null;
  const words = { checking: "Checking with the contract…", wallet: "Confirm in your wallet…", mining: "Sent, waiting for the block…", done: "Done.", failed: tx.msg ?? "Failed." } as const;
  return (
    <p className={`text-[13.5px] ${tx.state === "failed" ? "text-risk" : tx.state === "done" ? "text-lime" : "text-muted"}`} data-testid="tx-line">
      {words[tx.state]}{" "}
      {tx.hash ? (
        <a className="qs-link qs-mono" href={explorerTx(tx.hash)} target="_blank" rel="noreferrer">
          {shortAddress(tx.hash, 10, 6)}
        </a>
      ) : null}
    </p>
  );
}

type Evidence = { found: boolean; ok: boolean; status: string | null; transfers: number; relation: string[]; block: number | null };

/** File a report about one spender: evidence tx (checked by the site first), a short note, and the bond. */
export function FileReport({ contract, spender, bond }: { contract: string; spender: string; bond: string }) {
  const { tx, send } = useSend();
  const [hash, setHash] = useState("");
  const [note, setNote] = useState("");
  // Answers are stored with the hash they belong to, so a changed input never shows an old answer.
  const [evAns, setEv] = useState<{ hash: string; ev?: Evidence; err?: string } | null>(null);
  const valid = /^0x[0-9a-fA-F]{64}$/.test(hash);
  const noteBytes = new TextEncoder().encode(note).length;

  useEffect(() => {
    if (!valid) return;
    const t = setTimeout(() => {
      fetch(`/api/evidence-check?tx=${hash}&spender=${spender}`)
        .then(async (r) => {
          const j = await r.json();
          if (!r.ok) throw new Error(j.error);
          setEv({ hash, ev: j });
        })
        .catch((e) => setEv({ hash, err: e instanceof Error ? e.message : "Could not read the transaction." }));
    }, 300);
    return () => clearTimeout(t);
  }, [hash, spender, valid]);
  const ev = valid && evAns?.hash === hash ? (evAns.ev ?? null) : null;
  const evErr = valid && evAns?.hash === hash ? (evAns.err ?? null) : null;

  const usable = ev?.found && ev.ok && ev.transfers > 0 && ev.relation.length > 0;
  return (
    <div className="grid gap-3" data-testid="file-report">
      <label className="grid gap-1 text-[14px]">
        <span className="text-muted">Evidence: hash of a transaction in which this spender moved tokens without the owner&apos;s intent</span>
        <input className="qs-field qs-mono" value={hash} onChange={(e) => setHash(e.target.value.trim())} placeholder="0x… (66 characters)" />
      </label>
      {ev ? (
        <div className="qs-note" data-testid="evidence-result">
          {!ev.found ? (
            "No such transaction on Robinhood Chain."
          ) : (
            <>
              Transaction {ev.status} in block {ev.block?.toLocaleString("en-US")}, {ev.transfers} token transfer{ev.transfers === 1 ? "" : "s"}.{" "}
              {ev.relation.length ? `Link to the spender: ${ev.relation.join(", ")}.` : "The spender takes no part in it."}{" "}
              {usable ? "The site can file it; reviewers decide." : "The site does not file a report with this evidence."}
            </>
          )}
        </div>
      ) : null}
      {evErr ? <p className="text-[13.5px] text-risk">{evErr}</p> : null}
      <label className="grid gap-1 text-[14px]">
        <span className="text-muted">Note, stored on chain in the event ({noteBytes}/280 bytes)</span>
        <textarea className="qs-field min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} />
      </label>
      <button
        type="button"
        className="qs-btn justify-self-start"
        disabled={!usable || noteBytes > 280 || tx.state === "checking" || tx.state === "wallet" || tx.state === "mining"}
        onClick={() =>
          void send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "report", args: [spender as `0x${string}`, hash as `0x${string}`, note] }), BigInt(bond), () =>
            read<bigint>({ to: contract, abi: REPORTS_ABI, fn: "previewReport", args: [BigInt(bond), spender, hash] }),
          )
        }
      >
        File report with {formatEther(BigInt(bond))} ETH bond
      </button>
      <TxLine tx={tx} />
    </div>
  );
}

type ReportLite = { id: number; reporter: string; disputer: string | null; status: string; filedAt: number };

/** Dispute, vote, resolve and expire for one report; each button checks the contract's preview first. */
export function ReportControls({ contract, report, bond, now }: { contract: string; report: ReportLite; bond: string; now: number }) {
  const { w, tx, send } = useSend();
  const [note, setNote] = useState("");
  const id = BigInt(report.id);
  const me = w.address?.toLowerCase();
  const [reviewerOf, setReviewerOf] = useState<string | null>(null);
  useEffect(() => {
    if (!me) return;
    read<boolean>({ to: contract, abi: REPORTS_ABI, fn: "isActiveReviewer", args: [me] })
      .then((v) => setReviewerOf(v ? me : null))
      .catch(() => setReviewerOf(null));
  }, [me, contract]);
  const reviewer = Boolean(me && reviewerOf === me);
  if (report.status !== "Open") return null;
  const dispute = () =>
    send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "dispute", args: [id, note] }), BigInt(bond), () =>
      read<bigint>({ to: contract, abi: REPORTS_ABI, fn: "previewDispute", args: [w.address!, BigInt(bond), id] }),
    );
  const vote = (uphold: boolean) =>
    send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "vote", args: [id, uphold] }), 0n, () => read<bigint>({ to: contract, abi: REPORTS_ABI, fn: "previewVote", args: [w.address!, id] }));
  const resolve = () => send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "resolve", args: [id] }), 0n, () => read<bigint>({ to: contract, abi: REPORTS_ABI, fn: "previewResolve", args: [id] }));
  const expire = () => send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "expire", args: [id] }), 0n);
  const expirable = now >= report.filedAt + 30 * 86_400;
  return (
    <div className="grid gap-4" data-testid="report-controls">
      {!report.disputer ? (
        <div className="grid gap-2">
          <p className="text-[14px] text-muted">The spender&apos;s side, or anyone who thinks the report is wrong, can dispute within 72 hours of filing with the same bond.</p>
          <input className="qs-field" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="Why the report is wrong (stored on chain)" />
          <button type="button" className="qs-btn qs-btn-ghost justify-self-start" onClick={() => void dispute()}>
            Dispute with {formatEther(BigInt(bond))} ETH bond
          </button>
        </div>
      ) : null}
      {reviewer ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="qs-btn qs-btn-sm" onClick={() => void vote(true)}>
            Vote: uphold
          </button>
          <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void vote(false)}>
            Vote: reject
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void resolve()}>
          Resolve (anyone, once a side has the quorum and 72 hours passed)
        </button>
        {expirable ? (
          <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void expire()}>
            Expire (30 days passed: both bonds return)
          </button>
        ) : null}
      </div>
      <TxLine tx={tx} />
      {!w.address ? <p className="text-[13px] text-faint">Connect a wallet to act on this report. Reading needs none.</p> : null}
      {w.address && me && (me === report.reporter || me === report.disputer) ? <p className="text-[13px] text-faint">You are a party to this report.</p> : null}
    </div>
  );
}

/** Pull payouts: anyone with a credit (won bonds, returned stakes) withdraws it here. */
export function WithdrawCredit({ contract }: { contract: string }) {
  const { w, tx, send } = useSend();
  const [creditOf, setCredit] = useState<{ who: string; v: bigint } | null>(null);
  const who = w.address;
  useEffect(() => {
    if (!who) return;
    read<bigint>({ to: contract, abi: REPORTS_ABI, fn: "credit", args: [who] })
      .then((v) => setCredit({ who, v }))
      .catch(() => setCredit(null));
  }, [who, contract]);
  const credit = who && creditOf?.who === who ? creditOf.v : null;
  if (!w.address || !credit) return null;
  return (
    <div className="qs-card flex flex-wrap items-center gap-3 p-4">
      <span className="text-[14px]">{formatEther(credit)} ETH is credited to your wallet on QsafeReports.</span>
      <button type="button" className="qs-btn qs-btn-sm" onClick={() => void send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: "withdraw", args: [] }), 0n)}>
        Withdraw
      </button>
      <TxLine tx={tx} />
    </div>
  );
}

/** Reviewer actions for the connected wallet: stake (founders and candidates), leave, finish exit, vote on candidates. */
export function ReviewerActions({ contract, stake, candidates }: { contract: string; stake: string; candidates: string[] }) {
  const { w, tx, send } = useSend();
  const [me, setMe] = useState<{ who: string; role: number; active: boolean } | null>(null);
  const who = w.address;
  useEffect(() => {
    if (!who) return;
    Promise.all([
      read<readonly [number, bigint, bigint, number, number, number]>({ to: contract, abi: REPORTS_ABI, fn: "reviewers", args: [who] }),
      read<boolean>({ to: contract, abi: REPORTS_ABI, fn: "isActiveReviewer", args: [who] }),
    ])
      .then(([r, a]) => setMe({ who, role: Number(r[0]), active: a }))
      .catch(() => setMe(null));
  }, [who, contract]);
  const role = who && me?.who === who ? me.role : null;
  const active = Boolean(who && me?.who === who && me.active);
  if (!w.address) return <p className="text-[13.5px] text-faint">Connect a wallet to stake as a reviewer or act as one.</p>;
  const call = (fn: string, args: unknown[] = [], value = 0n) => send(contract, encodeFunctionData({ abi: REPORTS_ABI, functionName: fn, args } as never), value);
  return (
    <div className="grid gap-3" data-testid="reviewer-actions">
      <div className="flex flex-wrap gap-2">
        {role === 0 || role === 1 ? (
          <button type="button" className="qs-btn qs-btn-sm" onClick={() => void call("stake", [], BigInt(stake))}>
            Stake {formatEther(BigInt(stake))} ETH {role === 1 ? "(founding reviewer)" : "and apply"}
          </button>
        ) : null}
        {role === 2 ? (
          <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void call("withdrawApplication")}>
            Withdraw application
          </button>
        ) : null}
        {role === 3 ? (
          <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void call("leave")}>
            Leave (stake returns after 7 days)
          </button>
        ) : null}
        {role === 4 ? (
          <button type="button" className="qs-btn qs-btn-sm qs-btn-ghost" onClick={() => void call("finishExit", [w.address])}>
            Finish exit
          </button>
        ) : null}
      </div>
      {active && candidates.length ? (
        <div className="grid gap-2">
          {candidates.map((c) => (
            <button key={c} type="button" className="qs-btn qs-btn-sm qs-btn-ghost justify-self-start" onClick={() => void call("voteAdmit", [c])}>
              Vote to admit {shortAddress(c)}
            </button>
          ))}
        </div>
      ) : null}
      <TxLine tx={tx} />
    </div>
  );
}

