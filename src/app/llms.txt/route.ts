import { BRAND, CHAIN, TOKEN, hasGithub } from "@/config/brand";
import { CONTRACTS, DEPLOYED, PARAMS, QUORUM_RULE, reportsLive, reportsSentence, reviewerPowers } from "@/config/contracts";
import { NOT_A_GUARANTEE, RISK_RULES, SCORE_EXCEPTIONS } from "@/lib/risk";

export const dynamic = "force-static";

export function GET() {
  const lines = [
    `# ${BRAND.name}`,
    "",
    `> ${BRAND.description} ${reportsSentence()}`,
    "",
    "## What works",
    `- /check and /address/<address>: ERC-20 and Permit2 approvals of any ${CHAIN.name} address (chain id ${CHAIN.id}), read live, with an open risk score. No wallet needed.`,
    "- Revoke from the owner's wallet: approve(spender, 0) per ERC-20 pair, Permit2 lockdown for Permit2 pairs; EIP-5792 batch when the wallet supports it.",
    `- QsafeReports: ${reportsLive() ? CONTRACTS.reports : "not deployed yet"}. Bond ${Number(PARAMS.bondWei) / 1e18} ETH, reviewer stake ${Number(PARAMS.stakeWei) / 1e18} ETH, quorum: ${QUORUM_RULE}.`,
    ...(reportsLive() ? [`- Founding reviewers (team wallets): ${DEPLOYED.founders.join(", ")}. Whether they have staked is read from the contract at ${BRAND.url}/api/proof (contracts.qsafeReports.founderStake); a report filed while fewer than 2 reviewers are active can only expire.`] : []),
    ...reviewerPowers().map((t) => `- ${t}`),
    "",
    "## Risk score rules",
    ...RISK_RULES.map((r) => `- +${r.points} ${r.label}: ${r.when}`),
    ...SCORE_EXCEPTIONS.map((e) => `- Exception, ${e.label}: ${e.when}.`),
    `- Bands: low < 25, medium 25-49, high >= 50. A low score does not mean an approval cannot be misused. ${NOT_A_GUARANTEE}`,
    "",
    "## Not claimed",
    "- QantSafe checks today's risk: token approvals. It makes no post-quantum claim.",
    "- ERC-20 approvals of tokens outside the list that the address neither holds nor added are not found.",
    "",
    "## Links",
    `- How it works: ${BRAND.url}/docs`,
    `- Reports: ${BRAND.url}/reports`,
    `- Machine-readable state: ${BRAND.url}/api/proof`,
    `- Token: ${BRAND.symbol} ${TOKEN.isLive ? BRAND.ca : "not launched"}`,
    ...(hasGithub ? [`- Source: ${BRAND.github}`] : []),
    ...(BRAND.hasX ? [`- X: ${BRAND.x}`] : []),
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
