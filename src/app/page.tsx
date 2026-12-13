import Link from "next/link";
import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { MIN_QUORUM, PARAMS, reportsLive } from "@/config/contracts";
import { UNIVERSE_SPENDERS, UNIVERSE_TOKENS } from "@/config/universe.generated";
import { CheckForm } from "@/components/check/CheckForm";
import { Showcase } from "@/components/site/Showcase";
import { Accordion } from "@/components/site/Accordion";
import { JsonLd } from "@/components/site/JsonLd";
import { NOT_A_GUARANTEE, RISK_RULES } from "@/lib/risk";
import { faqLd, pageMeta, HOME_DESCRIPTION, HOME_TITLE } from "@/lib/seo";

export const metadata = pageMeta({ path: "/", title: HOME_TITLE, description: HOME_DESCRIPTION });

const FAQ = [
  { q: "Do I need to connect a wallet?", a: "No. Checking any address only reads the chain. A wallet is needed only to revoke your own approvals or to file, dispute or review a report." },
  { q: "Where do the numbers come from?", a: `Allowances, balances and spender code are read from ${CHAIN.name} when you open a check; prices come from Chainlink feeds on ${CHAIN.name}. Nothing is typed in by hand.` },
  { q: "Does a low score mean an approval is fine?", a: `No. A score only adds up the published rules. A spender with a low score can still be misused or changed later; revoke what you do not use. ${NOT_A_GUARANTEE}` },
  { q: "What does a revoke cost?", a: "Only gas, paid from your wallet. The check page can preview it: the chain estimates the exact calls from the checked address before anything is signed." },
  { q: `Do I need ${BRAND.symbol}?`, a: `No. Checking, previewing and revoking never need the token. ${TOKEN.isLive ? `${BRAND.symbol} is live; the only address is the one on the token page and in the footer.` : `${BRAND.symbol} has not launched.`}` },
];

export default function Home() {
  const unlimited = RISK_RULES.find((r) => r.id === "unlimited")!;
  return (
    <>
      <JsonLd data={faqLd(FAQ)} />
      <section className="qs-wrap pt-16 text-center sm:pt-24">
        <div className="mx-auto grid max-w-[860px] justify-items-center gap-6">
          <p className="qs-eyebrow qs-rise">Token approvals on {CHAIN.name}</p>
          <h1 className="qs-h1 qs-rise" style={{ ["--d" as string]: "60ms" }}>
            {BRAND.slogan}
          </h1>
          <p className="qs-lead qs-rise max-w-[640px]" style={{ ["--d" as string]: "120ms" }}>
            Paste any address. {BRAND.name} reads the approvals it gave, what each spender can reach at today&apos;s Chainlink price, and when it was set. {BRAND.tagline}
          </p>
          <div className="qs-rise w-full max-w-[640px]" style={{ ["--d" as string]: "180ms" }}>
            <CheckForm />
          </div>
        </div>
        <Showcase />
      </section>

      <section className="qs-wrap mt-28 grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="grid content-start gap-4" data-reveal>
          <p className="qs-eyebrow">How a check works</p>
          <h2 className="qs-h2">Four passes, all on the page while they run</h2>
          <p className="qs-body">Every step shows its progress, and anything the chain did not answer is listed as a gap instead of being skipped.</p>
        </div>
        <Accordion
          items={[
            { title: "Quick pass over known pairs", body: `${UNIVERSE_TOKENS.length} tokens seen in recent approvals on ${CHAIN.name} (stock tokens included) × ${UNIVERSE_SPENDERS.length} spenders, ERC-20 and Permit2, read live through Multicall3 in a few calls.` },
            { title: "Log scan across the chain's history", body: "Permit2 logs of the address for every token, and Approval logs of each token it holds, approved or that you add, in windows of 10 million blocks. Finds spenders outside the list and the date each approval was set." },
            { title: "Live values and spender facts", body: `Allowance and balance at the latest block, the reachable value at the Chainlink price, whether the spender has contract code, whether its source is published${reportsLive() ? ", and reports on QsafeReports" : " (reports on QsafeReports once the contract is deployed; it is not yet)"}.` },
            { title: "A score you can read", body: `Each rule adds points: an unlimited amount adds ${unlimited.points}, and so on. Every result shows which rules matched. The formula is on How it works.` },
          ]}
        />
      </section>

      <section className="qs-wrap mt-28 grid gap-5 md:grid-cols-2">
        <article className="qs-panel grid content-start gap-4 p-7 sm:p-10" data-reveal>
          <p className="qs-eyebrow">Revoke</p>
          <h2 className="qs-h3 text-[28px]">From your own wallet, previewed first</h2>
          <p className="qs-body">
            Tick the approvals to remove. The chain estimates the exact calls from your address before the wallet opens: approve to zero for each ERC-20 pair, one Permit2 lockdown for every Permit2 pair. Wallets that support EIP-5792 get one request; others get one confirmation per call.
          </p>
          <Link href="/check" className="qs-btn justify-self-start">
            Check an address
          </Link>
        </article>
        <article className="qs-panel grid content-start gap-4 p-7 sm:p-10" data-reveal style={{ ["--d" as string]: "80ms" }}>
          <p className="qs-eyebrow">Reports</p>
          <h2 className="qs-h3 text-[28px]">Claims about spenders cost a bond</h2>
          <p className="qs-body">
            On the QsafeReports contract a report carries a {Number(PARAMS.bondWei) / 1e18} ETH bond and a transaction as evidence. Anyone can dispute it with the same bond, and a majority of the staked reviewers active when it was filed decides (at least {MIN_QUORUM} votes). The founding reviewers are team wallets, so until outside reviewers are admitted every decision is the team's; stakes are never slashed. {reportsLive() ? `It is live on ${CHAIN.name}; whether the founders have staked, and so whether a report can be decided yet, is read from the contract on the Reports page.` : "The contract is not deployed yet."}
          </p>
          <Link href="/reports" className="qs-btn qs-btn-ghost justify-self-start">
            Read the rules
          </Link>
        </article>
      </section>

      <section className="qs-wrap mt-28 grid gap-6">
        <div className="grid max-w-[760px] gap-3" data-reveal>
          <p className="qs-eyebrow">The score, rule by rule</p>
          <h2 className="qs-h2">Nothing hidden in a number</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {RISK_RULES.map((r, i) => (
            <div key={r.id} className="qs-card p-5" data-hover data-reveal style={{ ["--d" as string]: `${(i % 4) * 60}ms` }}>
              <p className="qs-mono text-[22px] font-semibold text-lime">+{r.points}</p>
              <p className="mt-2 font-medium">{r.label}</p>
              <p className="mt-1 text-[13.5px] text-muted">{r.when}</p>
            </div>
          ))}
        </div>
        <p className="text-[14px] text-muted">
          A low score does not mean an approval cannot be misused. {NOT_A_GUARANTEE} <Link href="/docs#score" className="qs-link">Full formula and bands</Link>
        </p>
      </section>

      <section className="qs-wrap mt-28 grid gap-8 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="grid content-start gap-3" data-reveal>
          <p className="qs-eyebrow">Questions</p>
          <h2 className="qs-h2">Short answers</h2>
        </div>
        <Accordion first={-1} items={FAQ.map((f) => ({ title: f.q, body: f.a }))} />
      </section>

      <section className="qs-wrap mt-28">
        <div className="qs-showcase grid justify-items-center gap-5 px-6 py-14 text-center" data-reveal>
          <h2 className="qs-h2 max-w-[700px]">See what your approvals reach today</h2>
          <div className="w-full max-w-[620px]">
            <CheckForm />
          </div>
        </div>
      </section>
    </>
  );
}
