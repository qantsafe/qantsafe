import { isAddress } from "@/config/brand";

/*
 * QsafeReports on Robinhood Chain. Empty until the owner deploys it from the local /deploy page; then the address, the deploy
 * block and the deploy transaction go here (one place) and every page, /api/proof and llms.txt read them.
 *
 * Economic parameters, fixed at deploy (reasons in the internal notes, "Economic parameters"):
 *   bond 0.005 ETH for a report and the same for a dispute, reviewer stake 0.01 ETH, quorum 2, 72 h review wait,
 *   30-day expiry, 72 h reviewer activation, 7-day reviewer exit.
 */
export const DEPLOYED = {
  reports: "" as string,
  deployBlock: 0,
  deployTx: "" as string,
  /** Founding reviewers named in the constructor (team wallets), in order. */
  founders: [] as string[],
};

/** Parameters the deploy page passes to the constructor. Changing them after deploy is impossible. */
export const PARAMS = {
  bondWei: 5_000_000_000_000_000n, // 0.005 ETH
  stakeWei: 10_000_000_000_000_000n, // 0.01 ETH
  quorum: 2,
  reviewWaitHours: 72,
  expiryDays: 30,
  activationHours: 72,
  exitDays: 7,
};

/** Local end-to-end runs (anvil, RPC on 127.0.0.1) may point the site at their own deployment. Ignored on any other RPC. */
const LOCAL_RPC = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL ?? "");
const localReports = LOCAL_RPC ? (process.env.NEXT_PUBLIC_QSAFE_LOCAL_REPORTS ?? "") : "";

export const CONTRACTS = {
  reports: (isAddress(localReports) ? localReports : DEPLOYED.reports).toLowerCase() as `0x${string}` | "",
  deployBlock: isAddress(localReports) ? Number(process.env.NEXT_PUBLIC_QSAFE_LOCAL_BLOCK ?? 0) : DEPLOYED.deployBlock,
};

export const reportsLive = () => isAddress(CONTRACTS.reports);

/** One sentence about spender reports for meta descriptions and llms.txt; it follows the deploy state, never a fixed claim. */
export function reportsSentence(): string {
  return reportsLive()
    ? "Spender reports carry an ETH bond on the QsafeReports contract and can be disputed; a report is never a verdict."
    : "Bonded spender reports are written and tested, but the QsafeReports contract is not deployed yet, so no report exists.";
}

/** Founding reviewers the team names in the constructor (team wallets); the deployed list wins once it exists. */
export const FOUNDERS_AT_DEPLOY = 3;

/**
 * Reviewer powers stated exactly as QsafeReports enforces them (QUORUM is an immutable constructor value; stakes are only ever
 * credited back). Used on /reports, /report/[id], /docs, /api/proof and llms.txt so every page says the same thing.
 */
export function reviewerPowers(): string[] {
  const n = DEPLOYED.founders.length || FOUNDERS_AT_DEPLOY;
  const q = PARAMS.quorum;
  return [
    `QUORUM is fixed at ${q} and cannot change after deploy. The ${n} founding reviewers are team wallets; any ${q} of them can uphold or reject a report, admit a reviewer or remove one. Until outside reviewers are admitted, every decision is the team's.`,
    `Admitting a reviewer takes ${q} votes from active reviewers, so outside reviewers join only if the team admits them, and while ${q} team wallets are active reviewers they can remove any other reviewer.`,
    `Stakes are never slashed: a stake is returned ${PARAMS.exitDays} days after leaving, also after a removal. It limits spam; it is not a penalty.`,
  ];
}

/**
 * Team transactions shown on /evidence once they exist: hash + what it proves. Gas is read from each receipt at request time,
 * never typed here.
 */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

/** A team wallet with real approvals, used as the first "Check a wallet" example once the owner names it. Empty = not set. */
export const TEAM_EXAMPLE_WALLET: string = "";
