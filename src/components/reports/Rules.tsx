import { MIN_QUORUM, PARAMS } from "@/config/contracts";

const eth = (wei: bigint) => `${Number(wei) / 1e18} ETH`;

/** The rules of QsafeReports in plain words; numbers come from the deploy parameters in src/config/contracts.ts. */
export function ReportRules() {
  const items = [
    ["File", `Anyone files a report about a spender with a transaction hash as evidence, a short note and a bond of ${eth(PARAMS.bondWei)}. The site first checks the transaction exists, moved tokens and involves the spender; the contract itself cannot read receipts.`],
    ["Dispute", `Within ${PARAMS.reviewWaitHours} hours anyone except the reporter can dispute with the same bond and a note.`],
    ["Review", `Active reviewers vote uphold or reject. A side wins with a majority of the reviewers active when the report was filed (never fewer than ${MIN_QUORUM} votes) and more votes than the other side; reviewers who joined later do not vote on it. resolve() works only after the ${PARAMS.reviewWaitHours}-hour wait, so a dispute always has time to arrive. Reporter and disputer cannot vote on their own report.`],
    ["Payouts", "Upheld: the reporter gets back their bond plus the disputer's. Rejected with a dispute: the disputer gets both bonds. Rejected without a dispute: the reporter's bond goes to the burn address. Payouts are credited and withdrawn by their owner."],
    ["Expiry", `A report with no decision after ${PARAMS.expiryDays} days can be expired by anyone; every bond goes back.`],
    ["Reviewers", `A reviewer stakes ${eth(PARAMS.stakeWei)}. Founding reviewers are named at deploy; anyone else applies by staking and becomes active after admission by a majority of the active reviewers and ${PARAMS.activationHours} hours. A reviewer can be removed by the same majority, never by their own vote; the stake is never slashed and returns ${PARAMS.exitDays} days after leaving, also after a removal.`],
    ["No admin", "The contract has no owner, no pause and no upgrade. Its parameters are fixed at deploy."],
  ];
  return (
    <ol className="grid gap-3">
      {items.map(([t, d], i) => (
        <li key={t} className="qs-card grid gap-1 p-4 md:grid-cols-[160px_1fr]" data-reveal style={{ ["--d" as string]: `${i * 50}ms` }}>
          <span className="font-medium">
            <span className="qs-mono mr-2 text-lime">0{i + 1}</span>
            {t}
          </span>
          <span className="qs-body">{d}</span>
        </li>
      ))}
    </ol>
  );
}
