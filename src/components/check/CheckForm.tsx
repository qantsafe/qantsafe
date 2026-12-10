"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useWallet } from "@/components/wallet/WalletProvider";

/**
 * Paste an address, or let the site pick one with live approvals: the team's wallet once it is named, otherwise a plain
 * wallet that set an approval on a priced token in the newest blocks (src/lib/server/example.ts). No wallet needed.
 */
export function CheckForm({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const w = useWallet();
  const [value, setValue] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  function go(a: string) {
    const v = a.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(v)) return setNote("Paste a Robinhood Chain address: 0x followed by 40 hex characters.");
    router.push(`/address/${v.toLowerCase()}`);
  }

  async function pick() {
    setPicking(true);
    setNote(null);
    try {
      const r = await fetch("/api/example");
      const j = (await r.json()) as { address?: string; source?: string; error?: string };
      if (!r.ok || !j.address) throw new Error(j.error ?? "No address could be picked right now.");
      router.push(`/address/${j.address}?from=${j.source === "team" ? "team" : "recent"}`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "No address could be picked right now.");
      setPicking(false);
    }
  }

  return (
    <div className="grid w-full gap-3" data-testid="check-form">
      <form
        className="flex w-full flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          go(value);
        }}
      >
        <input className="qs-input" placeholder="Any Robinhood Chain address (0x…)" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Address to check" spellCheck={false} autoComplete="off" />
        <button type="submit" className="qs-btn shrink-0">
          Check approvals
        </button>
      </form>
      <div className={`flex flex-wrap items-center gap-2 ${compact ? "" : "justify-center"}`}>
        <button type="button" className="qs-btn qs-btn-ghost qs-btn-sm" onClick={() => void pick()} disabled={picking} data-testid="check-busy-wallet">
          {picking ? "Picking from the newest blocks…" : "Check a wallet from the chain"}
        </button>
        {w.address ? (
          <button type="button" className="qs-btn qs-btn-ghost qs-btn-sm" onClick={() => go(w.address!)}>
            Check my connected wallet
          </button>
        ) : null}
      </div>
      {note ? <p className="text-[13.5px] text-amber">{note}</p> : null}
    </div>
  );
}
