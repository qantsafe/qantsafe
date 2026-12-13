import { BRAND, LAUNCHPAD, TOKEN, buyUrl, chartUrl } from "@/config/brand";
import { CaPill } from "@/components/site/CaPill";
import { MARK_V } from "@/components/site/Mark";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/token", title: `${BRAND.symbol} | QantSafe`, description: `${BRAND.symbol}, the QantSafe token. QantSafe works without it: checking and revoking need only gas.` });

export default function TokenPage() {
  return (
    <div className="qs-wrap grid max-w-[900px] gap-8 pb-10 pt-12">
      <div className="grid gap-3">
        {/* The owner's mark in its own colour (plain img: small icons stay blank through next/image). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/brand/qantsafe-mark-square.webp?v=${MARK_V}`} alt={`${BRAND.symbol} mark`} width={64} height={64} className="qs-rise h-16 w-16" />
        <p className="qs-eyebrow qs-rise">Token</p>
        <h1 className="qs-h2 qs-rise">
          {BRAND.symbol}, the {BRAND.name} token
        </h1>
        <p className="qs-lead qs-rise">{TOKEN.isLive ? `${BRAND.symbol} is live on Robinhood Chain. Use only the address below.` : `${BRAND.symbol} has not launched. Until this page shows an address, any token using the name is not ours.`}</p>
      </div>
      <CaPill />
      <div className="flex flex-wrap gap-3">
        <a className="qs-btn" href={buyUrl()} target="_blank" rel="noreferrer">
          {TOKEN.isLive ? `Open on ${LAUNCHPAD.name}` : "At launch"}
        </a>
        {chartUrl(BRAND.ca) ? (
          <a className="qs-btn qs-btn-ghost" href={chartUrl(BRAND.ca)!} target="_blank" rel="noreferrer">
            Chart on DEXTools
          </a>
        ) : null}
      </div>
      {TOKEN.isLive ? <p className="qs-body">This is the only address. Check it here before you trade; we never DM first.</p> : null}
      <section className="qs-panel grid gap-3 p-6">
        <h2 className="qs-h3">What works without it</h2>
        <p className="qs-body">Everything. Checking any address, the score, the revoke preview and revoking need no token, only gas for the revoke itself. Reports and disputes are bonded in ETH, not in {BRAND.symbol}.</p>
      </section>
      <section className="qs-panel grid gap-3 p-6">
        <h2 className="flex flex-wrap items-center gap-2 qs-h3">
          Token features <span className="qs-chip" data-tone="amber">Concept</span>
        </h2>
        <p className="qs-body">Ideas only, not built and not promised: holders choosing which tokens join the quick-pass list, and a holder view of alerts once alerts exist. Nothing here is a reason to expect value.</p>
      </section>
    </div>
  );
}
