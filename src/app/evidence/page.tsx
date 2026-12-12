import { CHAIN, explorerAddress, explorerTx, shortAddress } from "@/config/brand";
import { CONTRACTS, DEPLOYED, EVIDENCE_TXS, reportsLive } from "@/config/contracts";
import { rpcBatch } from "@/lib/feeds/rpc";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/evidence", title: "Evidence | QantSafe", description: "Transactions the QantSafe team sent on Robinhood Chain, with gas read from each receipt." });

type Rc = { status: string; gasUsed: string; effectiveGasPrice: string; blockNumber: string } | null;

export default async function Evidence() {
  const txs = [...(DEPLOYED.deployTx ? [{ hash: DEPLOYED.deployTx, what: "Deploy QsafeReports" }] : []), ...EVIDENCE_TXS];
  const receipts: Rc[] = txs.length ? await rpcBatch<Rc>(txs.map((t) => ({ method: "eth_getTransactionReceipt", params: [t.hash] }))).catch(() => txs.map(() => null)) : [];
  return (
    <div className="qs-wrap grid max-w-[1000px] gap-8 pb-10 pt-12">
      <div className="grid gap-3">
        <p className="qs-eyebrow qs-rise">Evidence</p>
        <h1 className="qs-h2 qs-rise">Team transactions on {CHAIN.name}</h1>
        <p className="qs-lead qs-rise">Each line links to the explorer; gas is read from the receipt when this page loads.</p>
      </div>
      {reportsLive() ? (
        <p className="text-[14.5px]">
          QsafeReports:{" "}
          <a className="qs-link qs-mono" href={explorerAddress(CONTRACTS.reports)} target="_blank" rel="noreferrer">
            {CONTRACTS.reports}
          </a>
        </p>
      ) : null}
      {reportsLive() && EVIDENCE_TXS.length === 0 ? (
        <p className="qs-body" data-testid="evidence-pending">
          Only the deploy so far. The founders&apos; stakes, the team&apos;s first report, dispute, votes, resolve and revokes are added here as they are sent.
        </p>
      ) : null}
      {txs.length === 0 ? (
        <div className="qs-panel p-6" data-testid="evidence-empty">
          <p className="font-medium">Nothing here yet.</p>
          <p className="qs-body mt-2">QsafeReports is not deployed, and the team has not sent its first reports, disputes or revokes. This page lists them once they exist; nothing is shown before that.</p>
        </div>
      ) : (
        <div className="qs-panel overflow-x-auto">
          <table className="qs-table">
            <thead>
              <tr>
                <th>What</th>
                <th>Transaction</th>
                <th>Status</th>
                <th>Gas used</th>
              </tr>
            </thead>
            <tbody>
              {txs.map((t, i) => {
                const r = receipts[i];
                return (
                  <tr key={t.hash}>
                    <td>{t.what}</td>
                    <td>
                      <a className="qs-link qs-mono" href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
                        {shortAddress(t.hash, 10, 6)}
                      </a>
                    </td>
                    <td>{r ? (r.status === "0x1" ? "succeeded" : "reverted") : "not read"}</td>
                    <td className="qs-mono">{r ? Number(BigInt(r.gasUsed)).toLocaleString("en-US") : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
