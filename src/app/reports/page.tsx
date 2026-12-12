import Link from "next/link";
import { CHAIN, explorerAddress, shortAddress } from "@/config/brand";
import { CONTRACTS, DEPLOYED, FOUNDERS_AT_DEPLOY, PARAMS, QUORUM_RULE, quorumOf, reportsLive, reviewerPowers } from "@/config/contracts";
import { contractState, listReports } from "@/lib/server/reports";
import { ReportList } from "@/components/reports/ReportList";
import { ReportRules } from "@/components/reports/Rules";
import { ReviewerActions, WithdrawCredit } from "@/components/reports/ReportActions";
import { founderStake } from "@/lib/founderStake";
import { pageMeta } from "@/lib/seo";
import { unixNow } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = pageMeta({ path: "/reports", title: "Spender reports | QantSafe", description: `Reports about spenders on Robinhood Chain, filed with a bond, open to a bonded dispute, and decided by a majority of staked reviewers on the QsafeReports contract.${reportsLive() ? "" : " The contract is not deployed yet."}` });

const ROLE = ["None", "Founder, not staked yet", "Candidate", "Member", "Leaving", "Gone"];

export default async function ReportsPage() {
  const live = reportsLive();
  const [state, reports] = live ? await Promise.all([contractState().catch(() => null), listReports(100).catch(() => [])]) : [null, []];
  const now = unixNow();
  const stake = state ? founderStake(DEPLOYED.founders, state.reviewers, state.activeCount) : null;
  return (
    <div className="qs-wrap grid gap-8 pb-10 pt-10">
      <div className="grid max-w-[820px] gap-3">
        <p className="qs-eyebrow qs-rise">Reports</p>
        <h1 className="qs-h2 qs-rise">Spender reports, with a bond on each side</h1>
        <p className="qs-lead qs-rise">
          A report says &quot;this spender took tokens it should not have&quot;, with a transaction as evidence. It is a claim by its reporter until reviewers decide. The reviewers are team wallets today: a majority of the active reviewers decides, {quorumOf(FOUNDERS_AT_DEPLOY)} of the {FOUNDERS_AT_DEPLOY} founders once they have staked (details under Reviewers below).
        </p>
      </div>

      {!live ? (
        <div className="qs-panel grid gap-2 p-6" data-testid="reports-not-deployed">
          <p className="font-medium">QsafeReports is not deployed yet.</p>
          <p className="qs-body">
            The contract, its tests and its deploy parameters are in the source. Until it is on {CHAIN.name}, no report exists and no spender on this site shows a report. Planned parameters: bond {Number(PARAMS.bondWei) / 1e18} ETH, reviewer stake {Number(PARAMS.stakeWei) / 1e18} ETH, quorum: {QUORUM_RULE}.
          </p>
        </div>
      ) : state ? (
        <div className="grid gap-3 md:grid-cols-4" data-testid="reports-state">
          <Box label="Contract" value={shortAddress(CONTRACTS.reports)} href={explorerAddress(CONTRACTS.reports)} />
          <Box label="Reports filed" value={String(state.reportCount)} />
          <Box label="Active reviewers / quorum now" value={`${state.activeCount} / ${state.quorum}`} />
          <Box label="Bond / stake" value={`${Number(state.bond) / 1e18} / ${Number(state.stake) / 1e18} ETH`} />
        </div>
      ) : (
        <p className="qs-alert">The contract could not be read right now.</p>
      )}

      {stake ? (
        <p className={stake.quorumNow === null ? "qs-alert" : "qs-body"} data-testid="founder-stake">
          {stake.sentence}
        </p>
      ) : null}

      {live ? (
        <section className="grid gap-3">
          <h2 className="qs-h3">Newest reports</h2>
          {reports.length ? <ReportList reports={reports} /> : <p className="text-muted">No report has been filed yet.</p>}
          <p className="text-[13.5px] text-faint">
            To file a report, open the spender from an address check (or go to /spender/&lt;address&gt;).
          </p>
          <WithdrawCredit contract={CONTRACTS.reports} />
        </section>
      ) : null}

      <section className="grid gap-3">
        <h2 className="qs-h3">The rules, as the contract enforces them</h2>
        <ReportRules />
      </section>

      <section className="qs-panel grid gap-3 p-5 sm:p-7" id="reviewers">
        <h2 className="qs-h3">Reviewers</h2>
        <p className="qs-body">
          Reviewers can uphold or reject a report and admit or remove other reviewers. They cannot move anyone&apos;s tokens, change an allowance, or change the contract. Anyone can apply by staking.
        </p>
        <ul className="qs-body grid list-disc gap-1.5 pl-5" data-testid="reviewer-powers">
          {reviewerPowers().map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        {live && state ? (
          <ul className="grid gap-1 text-[14px]" data-testid="reviewer-list">
            {state.reviewers.map((r) => (
              <li key={r.address} className="flex flex-wrap gap-2">
                <a href={explorerAddress(r.address)} target="_blank" rel="noreferrer" className="qs-mono hover:text-lime">
                  {r.address}
                </a>
                <span className="qs-chip">{ROLE[r.role] ?? r.role}</span>
                {DEPLOYED.founders.map((f) => f.toLowerCase()).includes(r.address) ? <span className="qs-chip">team wallet</span> : null}
                {r.role === 3 && r.activeFrom > now ? <span className="qs-chip" data-tone="amber">active from {new Date(r.activeFrom * 1000).toISOString().slice(0, 16)} UTC</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {live && state ? <ReviewerActions contract={CONTRACTS.reports} stake={state.stake} candidates={state.reviewers.filter((r) => r.role === 2).map((r) => r.address)} /> : null}
      </section>
      <p className="text-[14px] text-muted">
        How reports change a score: <Link href="/docs#score" className="qs-link">risk score formula</Link>.
      </p>
    </div>
  );
}

function Box({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="qs-card p-4">
      <p className="qs-label">{label}</p>
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="qs-mono mt-1 block text-[18px] hover:text-lime">
          {value}
        </a>
      ) : (
        <p className="qs-mono mt-1 text-[18px]">{value}</p>
      )}
    </div>
  );
}
