import Link from "next/link";
import { CHAIN, explorerAddress, shortAddress } from "@/config/brand";
import { LOG_SPAN, MULTICALL3, PERMIT2 } from "@/config/chainfacts";
import { UNIVERSE_META, UNIVERSE_SPENDERS, UNIVERSE_TOKENS } from "@/config/universe.generated";
import { NOT_A_GUARANTEE, RISK_RULES, SCORE_EXCEPTIONS } from "@/lib/risk";
import { reportsLive, reviewerPowers } from "@/config/contracts";
import { pageMeta } from "@/lib/seo";

export const metadata = pageMeta({ path: "/docs", title: "How QantSafe works | Formula, coverage and limits", description: "The open risk score formula, what a check covers and what it does not, where each number is read, and what QantSafe does not claim." });

const H = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <h2 id={id} className="qs-h3 scroll-mt-28 text-[28px]">
    {children}
  </h2>
);

export default function Docs() {
  const priced = UNIVERSE_TOKENS.filter((t) => t.feed);
  const stocks = UNIVERSE_TOKENS.filter((t) => t.kind === "stock");
  return (
    <div className="qs-wrap grid gap-14 pb-10 pt-12 lg:grid-cols-[220px_1fr]">
      <nav className="hidden content-start gap-2 text-[14px] text-muted lg:sticky lg:top-28 lg:grid" aria-label="On this page">
        {[["score", "Risk score"], ["coverage", "Coverage"], ["sources", "Where numbers come from"], ["revoke", "Revoke"], ["reports", "Reports"], ["example", "Check a wallet from the chain"], ["claims", "What is not claimed"], ["lists", "Token and spender lists"]].map(([id, t]) => (
          <a key={id} href={`#${id}`} className="hover:text-ink">
            {t}
          </a>
        ))}
      </nav>
      <div className="grid min-w-0 gap-12">
        <div className="grid gap-3">
          <p className="qs-eyebrow qs-rise">How it works</p>
          <h1 className="qs-h2 qs-rise">Formula, coverage and limits</h1>
        </div>

        <section className="grid gap-4">
          <H id="score">Risk score</H>
          <p className="qs-body">Each approval starts at 0. Every matching rule adds its points; the total is capped at 100. Only the higher value rule counts, only the higher age rule counts, and an upheld report replaces an open one.</p>
          <div className="overflow-x-auto">
            <table className="qs-table" data-testid="formula">
              <thead>
                <tr>
                  <th>Points</th>
                  <th>Rule</th>
                  <th>Matches when</th>
                </tr>
              </thead>
              <tbody>
                {RISK_RULES.map((r) => (
                  <tr key={r.id}>
                    <td className="qs-mono text-lime">+{r.points}</td>
                    <td>{r.label}</td>
                    <td className="text-muted">{r.when}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="qs-body">Exceptions, applied after the rules:</p>
          <ul className="qs-body grid list-disc gap-2 pl-5" data-testid="score-exceptions">
            {SCORE_EXCEPTIONS.map((e) => (
              <li key={e.id}>
                <span className="text-ink">{e.label}</span>: {e.when}.
              </li>
            ))}
          </ul>
          <p className="qs-body">Bands: low under 25, medium 25 to 49, high 50 and up. The code is src/lib/risk.ts, with tests. A low score does not mean an approval cannot be misused: it means none of these rules matched.</p>
          <p className="qs-body font-medium text-ink" data-testid="not-a-guarantee">{NOT_A_GUARANTEE}</p>
        </section>

        <section className="grid gap-4">
          <H id="coverage">Coverage</H>
          <ul className="qs-body grid list-disc gap-2 pl-5">
            <li>Quick pass: {UNIVERSE_TOKENS.length} tokens × {UNIVERSE_SPENDERS.length} spenders, ERC-20 allowance and Permit2 allowance, read through Multicall3 ({shortAddress(MULTICALL3)}) at the latest block.</li>
            <li>Permit2: every token. The scan reads Permit2&apos;s Approval, Permit and Lockdown logs for the address over the whole chain history, in windows of {(LOG_SPAN / 1e6).toFixed(0)} million blocks.</li>
            <li>ERC-20: the Approval logs of each token the address holds from the list, each token found by the quick pass or the Permit2 scan, and each token you add on the check page, over the same history.</li>
            <li>Not covered: an ERC-20 approval of a token that is in none of those groups (for example a token you approved but never held, outside the list). Add its address on the check page.</li>
            <li>Limits measured on the official RPC: one address and one value per topic allows 10,000,000 blocks per query; at most 10,000 logs per answer. A window over that is split down to 500 blocks; a range that still fails is listed as a gap on the page.</li>
            <li>The node keeps no historical state, so a past allowance cannot be read; &quot;changed since&quot; compares the amount the latest log set with the live amount.</li>
          </ul>
        </section>

        <section className="grid gap-4">
          <H id="sources">Where numbers come from</H>
          <ul className="qs-body grid list-disc gap-2 pl-5">
            <li>Allowances, balances, contract code, block times: the {CHAIN.name} RPC, read by this site&apos;s server when you open a check. Finished log windows are cached for 30 days; the newest window for two minutes.</li>
            <li>Prices: Chainlink feeds on {CHAIN.name} ({priced.length} tokens have one), each with its update time on the row.</li>
            <li>Published source: Sourcify, plus Blockscout when the site is configured with a key. A contract name published with the source is chosen by whoever deployed it, so the site shows it as self-declared, and warns when it copies a name from the spender list at another address.</li>
            <li>Reports: the QsafeReports contract (spenderSummary and the report events).</li>
            <li>In the browser: the revoke preview (eth_estimateGas from the checked address) and the reads before each wallet request go through this site&apos;s read relay, which serves only a fixed set of read calls.</li>
          </ul>
        </section>

        <section className="grid gap-4">
          <H id="revoke">Revoke</H>
          <p className="qs-body">
            ERC-20 approvals are revoked with approve(spender, 0) on the token. Permit2 approvals are revoked with one lockdown call on Permit2 ({shortAddress(PERMIT2)}) for every ticked pair. When the wallet answers wallet_getCapabilities with batch support (EIP-5792), all calls go in one wallet request; otherwise they are sent one after another and each needs a confirmation. The preview asks the chain to estimate the same calls from the checked address; nothing is signed or sent. Some tokens give Permit2 an unlimited allowance in their own code (approve to Permit2 reverts with Permit2AllowanceIsFixedAtInfinity). The check asks the chain for each Permit2 row of that kind, marks it as not revocable and scores it 0; what Permit2 lets others take from such a token shows in its Permit2 rows.
          </p>
        </section>

        <section className="grid gap-4">
          <H id="reports">Reports</H>
          <p className="qs-body">
            {reportsLive() ? "" : "The QsafeReports contract is not deployed yet, so no report exists and no score has report points. "}Rules and bonds are on the <Link href="/reports" className="qs-link">Reports page</Link>. {reviewerPowers().join(" ")} A report adds points only while open (reported, not resolved) or once upheld; a rejected report adds nothing and is never shown as a clean result for the spender.
          </p>
        </section>

        <section className="grid gap-4">
          <H id="example">Check a wallet from the chain</H>
          <p className="qs-body">
            The button picks an address from the newest blocks: a plain wallet (no contract code) that set a non-zero approval on a priced token in the newest blocks (about five minutes, looking back up to about twenty when needed), made only a few approvals in that span, and still has that allowance live. It is a random recent approver, not a judgement. Once the team names its own wallet in the site config, the button checks that wallet instead.
          </p>
        </section>

        <section className="grid gap-4">
          <H id="claims">What is not claimed</H>
          <ul className="qs-body grid list-disc gap-2 pl-5">
            <li>QantSafe checks today&apos;s risk: token approvals. It makes no post-quantum claim.</li>
            <li>A score is not a verdict on a spender, and a report is a claim by its reporter until reviewers decide.</li>
            <li>The check does not see approvals outside the coverage above, NFT approvals, or signatures that were never used on chain.</li>
            <li>Nothing here moves tokens for you. Revokes are sent by your wallet after you read them.</li>
          </ul>
        </section>

        <section className="grid gap-4">
          <H id="lists">Token and spender lists</H>
          <p className="qs-body">
            Built {UNIVERSE_META.generatedAt.slice(0, 10)} from {UNIVERSE_META.approvalsSeen.toLocaleString("en-US")} Approval events in {UNIVERSE_META.windows} windows of {UNIVERSE_META.windowSize.toLocaleString("en-US")} blocks up to block {UNIVERSE_META.headBlock.toLocaleString("en-US")} (scripts/build-universe.mjs). {stocks.length} stock tokens are proven by their beacon proxy; names of other tokens are read live.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="qs-card max-h-[420px] overflow-auto p-4">
              <p className="qs-label mb-2">Tokens with a Chainlink feed</p>
              <ul className="grid gap-1 text-[13.5px]">
                {priced.map((t) => (
                  <li key={t.address} className="flex justify-between gap-3">
                    <span>{t.symbol}</span>
                    <a href={explorerAddress(t.address)} target="_blank" rel="noreferrer" className="qs-mono text-muted hover:text-lime">
                      {shortAddress(t.address)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <div className="qs-card max-h-[420px] overflow-auto p-4">
              <p className="qs-label mb-2">Spenders on the list</p>
              <ul className="grid gap-1 text-[13.5px]">
                {UNIVERSE_SPENDERS.map((s) => (
                  <li key={s.address} className="flex justify-between gap-3">
                    <span className="truncate">{s.label ?? (s.isContract ? "contract, no published name" : "wallet")}</span>
                    <a href={`/spender/${s.address}`} className="qs-mono shrink-0 text-muted hover:text-lime">
                      {shortAddress(s.address)}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
