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

/**
 * Team transactions shown on /evidence once they exist: hash + what it proves. Gas is read from each receipt at request time,
 * never typed here.
 */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

/** A team wallet with real approvals, used as the first "Check a wallet" example once the owner names it. Empty = not set. */
export const TEAM_EXAMPLE_WALLET: string = "";
