import Link from "next/link";
import { CheckForm } from "@/components/check/CheckForm";
import { pageMeta } from "@/lib/seo";
import { UNIVERSE_SPENDERS, UNIVERSE_TOKENS } from "@/config/universe.generated";

export const metadata = pageMeta({ path: "/check", title: "Check an address | QantSafe", description: "List the ERC-20 and Permit2 approvals any Robinhood Chain address gave, read live, with an open risk score. No wallet needed." });

export default function CheckPage() {
  return (
    <div className="qs-wrap grid gap-10 pb-10 pt-14">
      <div className="mx-auto grid max-w-[760px] justify-items-center gap-5 text-center">
        <p className="qs-eyebrow qs-rise">Check</p>
        <h1 className="qs-h1 qs-rise" style={{ ["--d" as string]: "60ms" }}>
          Check the approvals of any address
        </h1>
        <p className="qs-lead qs-rise" style={{ ["--d" as string]: "120ms" }}>
          No wallet, no sign-in. Paste an address and QantSafe reads its approvals from Robinhood Chain. Connect a wallet only to revoke your own.
        </p>
        <div className="qs-rise w-full" style={{ ["--d" as string]: "180ms" }}>
          <CheckForm />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[
          ["Quick pass", `${UNIVERSE_TOKENS.length} listed tokens × ${UNIVERSE_SPENDERS.length} listed spenders, ERC-20 and Permit2, read live in a few calls.`],
          ["Log scan", "Permit2 logs for every token, and Approval logs for the tokens the address holds or approved, across the whole chain history."],
          ["Live rows", "Allowance, balance, value at the Chainlink price, when it was set, who the spender is, and a score you can read rule by rule."],
        ].map(([t, d], i) => (
          <div key={t} className="qs-card p-6" data-reveal style={{ ["--d" as string]: `${i * 80}ms` }}>
            <p className="qs-mono text-[13px] text-lime">0{i + 1}</p>
            <h2 className="qs-h3 mt-2">{t}</h2>
            <p className="qs-body mt-2">{d}</p>
          </div>
        ))}
      </div>
      <p className="text-center text-[14px] text-muted">
        Exact coverage and limits: <Link href="/docs#coverage" className="qs-link">How it works</Link>
      </p>
    </div>
  );
}
