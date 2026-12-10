"use client";

import { useState } from "react";
import { encodeAbiParameters, formatEther } from "viem";
import { CHAIN, explorerAddress, explorerTx } from "@/config/brand";
import { explain, waitForReceipt } from "@/lib/client";
import { useWallet } from "@/components/wallet/WalletProvider";
import { useWalletModal } from "@/components/wallet/WalletButton";

/** Sends the creation transaction from the owner's wallet: compiled bytecode + (bond, stake, quorum, founders). */
export function DeployPanel({ bytecode, bond, stake, quorum }: { bytecode: string; bond: string; stake: string; quorum: number }) {
  const w = useWallet();
  const { open } = useWalletModal();
  const [founders, setFounders] = useState("");
  const [state, setState] = useState<{ msg: string; hash?: string; address?: string; block?: number } | null>(null);
  const list = founders.split(/[\s,]+/).filter(Boolean);
  const valid = list.length >= quorum && list.every((a) => /^0x[0-9a-fA-F]{40}$/.test(a)) && new Set(list.map((a) => a.toLowerCase())).size === list.length;
  async function deploy() {
    if (!w.address) return open();
    if (!w.onChain) return setState({ msg: `Switch the wallet to ${CHAIN.name} first.` });
    try {
      const args = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "address[]" }], [BigInt(bond), BigInt(stake), BigInt(quorum), list as `0x${string}`[]]);
      setState({ msg: "Confirm in your wallet…" });
      const hash = await w.sendTransaction({ data: `${bytecode}${args.slice(2)}` });
      setState({ msg: "Sent, waiting for the block…", hash });
      const r = await waitForReceipt(hash, 300_000);
      setState({ msg: r.ok ? "Deployed. Put the address, block and tx into src/config/contracts.ts (DEPLOYED)." : "The deploy reverted.", hash, address: r.contractAddress ?? undefined, block: r.blockNumber });
    } catch (e) {
      setState({ msg: explain(e) });
    }
  }
  return (
    <div className="qs-panel grid gap-4 p-6">
      <p className="text-[14.5px]">
        Bond {formatEther(BigInt(bond))} ETH · reviewer stake {formatEther(BigInt(stake))} ETH · quorum {quorum}
      </p>
      <label className="grid gap-1 text-[14px]">
        <span className="text-muted">Founding reviewers (team wallets, at least {quorum}, separated by commas or spaces). Each stakes afterwards from its own wallet.</span>
        <textarea className="qs-field qs-mono min-h-24" value={founders} onChange={(e) => setFounders(e.target.value)} />
      </label>
      <button type="button" className="qs-btn justify-self-start" disabled={!valid} onClick={() => void deploy()}>
        {w.address ? "Deploy from connected wallet" : "Connect wallet"}
      </button>
      {state ? (
        <div className="qs-note grid gap-1" data-testid="deploy-state">
          <span>{state.msg}</span>
          {state.hash ? <a className="qs-link qs-mono" href={explorerTx(state.hash)} target="_blank" rel="noreferrer">{state.hash}</a> : null}
          {state.address ? <a className="qs-link qs-mono" href={explorerAddress(state.address)} target="_blank" rel="noreferrer">{state.address} (block {state.block})</a> : null}
        </div>
      ) : null}
    </div>
  );
}
