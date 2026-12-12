import { isAddress } from "@/config/brand";

/*
 * QsafeReports on Robinhood Chain, deployed 12 Dec 2026. The address, the deploy block, the deploy transaction and the founders
 * live here (one place) and every page, /api/proof and llms.txt read them.
 *
 * Economic parameters, fixed at deploy (reasons in the internal notes, "Economic parameters"):
 *   bond 0.005 ETH for a report and the same for a dispute, reviewer stake 0.01 ETH, 72 h review wait, 30-day expiry,
 *   72 h reviewer activation, 7-day reviewer exit. The quorum is not a parameter: every vote needs a majority of the reviewers
 *   active when it opens, at least 2 (owner decision 12 Dec 2026, see quorumOf below).
 */
export const DEPLOYED = {
  reports: "0x2eb3de843303acc06f554e889aecbb8c9e527e0f" as string,
  deployBlock: 136027953,
  deployTx: "0x53304888175d6f5e67dc247ff73afa5e8af09d0a654049b9bf0dfa4d5ca67443" as string,
  /** Founding reviewers named in the constructor (team wallets), in order. */
  founders: [
    "0x9F780863c52428239b397eA4FE5F1A6a39d2e955",
    "0x4B7ebB0615cfa7A698BabBC095c4598aaeEDCE32",
    "0xc31e43Ce0991c27C22aEC3Bc3A913c169c250CDF",
  ] as string[],
};

/** Parameters the deploy page passes to the constructor. Changing them after deploy is impossible. */
export const PARAMS = {
  bondWei: 5_000_000_000_000_000n, // 0.005 ETH
  stakeWei: 10_000_000_000_000_000n, // 0.01 ETH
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

/** Smallest quorum of any vote (QsafeReports.MIN_QUORUM). */
export const MIN_QUORUM = 2;

/**
 * Mirror of QsafeReports.quorumOf: a majority of `active` reviewers, floor(active / 2) + 1, never less than MIN_QUORUM.
 * The contract applies it to the active count snapshotted when a vote opens (report filed, first admission or removal vote).
 */
export function quorumOf(active: number): number {
  return Math.max(MIN_QUORUM, Math.floor(Math.max(0, active) / 2) + 1);
}

/** The quorum rule in one phrase, for parameter lists. */
export const QUORUM_RULE = `a majority of the reviewers active when the vote opens, at least ${MIN_QUORUM}`;

/**
 * Reviewer powers stated exactly as QsafeReports enforces them (majority-of-active quorum, snapshotted per vote; stakes are only
 * ever credited back). Used on /reports, /report/[id], /docs, /api/proof and llms.txt so every page says the same thing.
 */
export function reviewerPowers(): string[] {
  const n = DEPLOYED.founders.length || FOUNDERS_AT_DEPLOY;
  return [
    `There is no fixed quorum. Every vote (on a report, an admission or a removal) needs a majority of the reviewers who are active when it opens: half of them rounded down, plus one, and never fewer than ${MIN_QUORUM}. The count is taken when the vote opens, so admitting, removing or activating reviewers later does not change a vote that is already running, and only reviewers who were active at that moment can vote in it.`,
    `The ${n} founding reviewers are team wallets. With the ${n} of them staked the quorum is ${quorumOf(n)}, so until outside reviewers are active every decision is the team's. Outside reviewers join only if a majority of the active reviewers admits them; the quorum then grows with them (${quorumOf(n + 1)} of ${n + 1}, ${quorumOf(n + 2)} of ${n + 2}), and while team wallets are a majority of the active reviewers the team still decides alone.`,
    `A reviewer never votes on their own removal or on a report they filed or disputed. Stakes are never slashed: a stake is returned ${PARAMS.exitDays} days after leaving, also after a removal. It limits spam; it is not a penalty.`,
  ];
}

/**
 * Team transactions shown on /evidence once they exist: hash + what it proves. Gas is read from each receipt at request time,
 * never typed here.
 */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

/** A team wallet with real approvals, used as the first "Check a wallet" example once the owner names it. Empty = not set. */
export const TEAM_EXAMPLE_WALLET: string = "";
