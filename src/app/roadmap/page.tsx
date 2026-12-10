import { reportsLive } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/roadmap", title: "Roadmap | QantSafe", description: "What QantSafe does today and what is planned. Planned items are not built yet." });

export default function Roadmap() {
  const now = [
    "Check any address: ERC-20 and Permit2 approvals, read live",
    "Open risk score with every matching rule shown",
    "Revoke preview from the checked address (eth_estimateGas)",
    "Revoke from your wallet: EIP-5792 batch when supported, otherwise one by one; Permit2 lockdown for many pairs at once",
    "Spender page: code, published source, curated name",
  ];
  const contract = reportsLive() ? "QsafeReports live: bonded reports, bonded disputes, staked reviewer quorum" : "QsafeReports: written and tested, not deployed yet";
  const planned = [
    ["Spender reach preview", "For one spender, the owners that approved it recently and how much it can reach in total."],
    ["Browser extension", "Read an approval request before the wallet asks you to sign it, using the same score."],
    ["Alerts for an address", "A notice when a new unlimited approval or a report about one of your spenders appears."],
    ["NFT approvals", "setApprovalForAll and single-token approvals, read the same way."],
  ];
  return (
    <div className="qs-wrap grid gap-10 pb-10 pt-12">
      <div className="grid max-w-[760px] gap-3">
        <p className="qs-eyebrow qs-rise">Roadmap</p>
        <h1 className="qs-h2 qs-rise">Built, and planned</h1>
        <p className="qs-lead qs-rise">Planned means not built. There are no dates on purpose.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <section className="qs-panel grid content-start gap-3 p-6" data-reveal>
          <h2 className="qs-h3">Working today</h2>
          <ul className="grid gap-2">
            {[...now, contract].map((t) => (
              <li key={t} className="flex gap-3 text-[15px]">
                <span className="qs-dot mt-2" data-off={t.includes("not deployed")} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="qs-panel grid content-start gap-3 p-6" data-reveal style={{ ["--d" as string]: "80ms" }}>
          <h2 className="qs-h3">Planned</h2>
          <ul className="grid gap-3" data-testid="planned">
            {planned.map(([t, d]) => (
              <li key={t} className="grid gap-1">
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {t} <span className="qs-chip">planned</span>
                </span>
                <span className="text-[14px] text-muted">{d}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
