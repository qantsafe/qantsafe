/*
 * The open risk score shown next to every approval. It is a score, not a verdict: a low score does not mean a spender can be
 * trusted and a high one does not prove it is malicious. The same formula is printed on /docs (RISK_RULES below feeds that page),
 * so anyone can recompute it from the numbers shown in the row.
 */

export type RiskInput = {
  /** Live allowance is at least 2^128 raw units (ERC-20 max approvals and Permit2 max both qualify). */
  unlimited: boolean;
  /** USD value the spender could move right now: min(allowance, balance) × Chainlink price. Null when the token has no feed. */
  valueUsd: number | null;
  /** The owner holds a non-zero balance of the token. */
  holdsToken: boolean;
  /** Days since the latest approval log for this pair; null when the pair was found without a log. */
  ageDays: number | null;
  /** Spender address has no contract code (a plain wallet). */
  spenderIsWallet: boolean;
  /** Public source code: true = verified somewhere we checked, false = checked and none found, null = could not check. */
  sourcePublished: boolean | null;
  /** Reports on QsafeReports about this spender. */
  reportsOpen: number;
  reportsUpheld: number;
};

export type RiskRule = { id: string; points: number; label: string; when: string };

export const RISK_RULES: RiskRule[] = [
  { id: "unlimited", points: 30, label: "Unlimited amount", when: "the live allowance is 2^128 raw units or more" },
  { id: "value-1000", points: 25, label: "$1,000+ reachable now", when: "min(allowance, balance) × Chainlink price ≥ $1,000" },
  { id: "value-100", points: 15, label: "$100+ reachable now", when: "the same value is ≥ $100 and < $1,000" },
  { id: "value-1", points: 5, label: "$1+ reachable now", when: "the same value is ≥ $1 and < $100" },
  { id: "value-unknown", points: 5, label: "Value not priced", when: "you hold the token but it has no Chainlink feed on Robinhood Chain" },
  { id: "age-90", points: 10, label: "Set 90+ days ago", when: "the latest approval log for this pair is 90 days old or older" },
  { id: "age-30", points: 5, label: "Set 30+ days ago", when: "the latest approval log is 30 to 89 days old" },
  { id: "wallet", points: 20, label: "Spender is a wallet", when: "the spender address has no contract code" },
  { id: "no-source", points: 10, label: "No public source found", when: "the spender is a contract and no verified source was found on Sourcify (or Blockscout when configured)" },
  { id: "report-open", points: 15, label: "Reported, not resolved", when: "at least one open report about the spender on QsafeReports" },
  { id: "report-upheld", points: 30, label: "Report upheld by reviewers", when: "at least one report upheld by the reviewer quorum" },
];

/**
 * Exceptions to the rules above, published with them (/docs, /api/proof, llms.txt) so the formula stays complete: a row that
 * reads "Unlimited" with score 0 is explained here, not only behind a button.
 */
export const SCORE_EXCEPTIONS: { id: string; label: string; when: string }[] = [
  {
    id: "fixed-by-token",
    label: "Allowance fixed in the token's code (Permit2): scored 0, not revocable",
    when: "the ERC-20 allowance to Permit2 is set to infinity by the token itself (approve(Permit2, 0) reverts with Permit2AllowanceIsFixedAtInfinity), so nobody can change it; what Permit2 can take from that token is in the Permit2 rows, which are scored by the rules above",
  },
  {
    id: "age-unconfirmed",
    label: "Age not confirmed: age rules not applied",
    when: "a block range of the same log source newer than the pair's approval log could not be read, so a newer approval may exist",
  },
];

/** Mandatory line under every result and on /docs. */
export const NOT_A_GUARANTEE = "A low score or a green result is not a security guarantee.";

export type Band = "low" | "medium" | "high";
export type RiskResult = { score: number; band: Band; hits: RiskRule[] };

const rule = (id: string) => RISK_RULES.find((r) => r.id === id)!;

export function scoreRisk(x: RiskInput): RiskResult {
  const hits: RiskRule[] = [];
  if (x.unlimited) hits.push(rule("unlimited"));
  if (x.valueUsd !== null) {
    if (x.valueUsd >= 1000) hits.push(rule("value-1000"));
    else if (x.valueUsd >= 100) hits.push(rule("value-100"));
    else if (x.valueUsd >= 1) hits.push(rule("value-1"));
  } else if (x.holdsToken) {
    hits.push(rule("value-unknown"));
  }
  if (x.ageDays !== null) {
    if (x.ageDays >= 90) hits.push(rule("age-90"));
    else if (x.ageDays >= 30) hits.push(rule("age-30"));
  }
  if (x.spenderIsWallet) hits.push(rule("wallet"));
  else if (x.sourcePublished === false) hits.push(rule("no-source"));
  if (x.reportsUpheld > 0) hits.push(rule("report-upheld"));
  else if (x.reportsOpen > 0) hits.push(rule("report-open"));
  const score = Math.min(100, hits.reduce((n, h) => n + h.points, 0));
  return { score, band: score >= 50 ? "high" : score >= 25 ? "medium" : "low", hits };
}

/** Applies the published exceptions: an allowance fixed in the token's code scores 0 with no rule hits. */
export function applyExceptions(result: RiskResult, x: { fixedByToken: boolean }): RiskResult {
  return x.fixedByToken ? { score: 0, band: "low", hits: [] } : result;
}

/** "Unlimited" threshold: 2^128 raw units. */
export const UNLIMITED_FLOOR = 1n << 128n;

/** USD value of `raw` units with `decimals`, priced by a Chainlink answer with `feedDecimals`. Float is fine for display. */
export function usdValue(raw: bigint, decimals: number, answer: bigint, feedDecimals: number): number {
  if (raw <= 0n || answer <= 0n) return 0;
  // Keep 6 decimals of precision for the token amount before converting to a float.
  const scaled = (raw * 1_000_000n) / 10n ** BigInt(decimals);
  return (Number(scaled) / 1e6) * (Number(answer) / 10 ** feedDecimals);
}
