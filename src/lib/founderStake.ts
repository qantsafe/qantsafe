import { MIN_QUORUM, PARAMS, quorumOf } from "@/config/contracts";

/* What the founders' stakes mean for reports right now, from values read on QsafeReports (never typed in). */

/** QsafeReports.Role index of a staked, admitted reviewer (founders become Member when they stake). */
const ROLE_MEMBER = 3;

export type FounderStake = {
  /** Founders named in the constructor. */
  total: number;
  /** Founders whose role on the contract is Member (staked). */
  staked: number;
  /** activeReviewerCount on the contract. */
  active: number;
  /** Votes a report filed now would need, or null when that quorum is out of reach (fewer active reviewers than MIN_QUORUM). */
  quorumNow: number | null;
  /** One honest sentence for the pages. */
  sentence: string;
};

export function founderStake(founders: string[], reviewers: { address: string; role: number }[], active: number): FounderStake {
  const set = new Set(founders.map((f) => f.toLowerCase()));
  const staked = reviewers.filter((r) => set.has(r.address.toLowerCase()) && r.role === ROLE_MEMBER).length;
  const total = founders.length;
  const reachable = active >= MIN_QUORUM;
  const head = `${staked} of ${total} founding reviewers (team wallets) staked, ${active} active reviewer${active === 1 ? "" : "s"}.`;
  const sentence = reachable
    ? `${head} A report filed now needs ${quorumOf(active)} matching votes from those ${active}.`
    : `${head} Until at least ${MIN_QUORUM} reviewers are active, a report filed now cannot be decided: no quorum is reachable for it, so it can only expire after ${PARAMS.expiryDays} days with both bonds returned.`;
  return { total, staked, active, quorumNow: reachable ? quorumOf(active) : null, sentence };
}
