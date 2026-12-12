import { BRAND, CHAIN, TOKEN, hasGithub } from "@/config/brand";
import { PERMIT2, MULTICALL3 } from "@/config/chainfacts";
import { CONTRACTS, DEPLOYED, PARAMS, QUORUM_RULE, reportsLive, reviewerPowers } from "@/config/contracts";
import { UNIVERSE_META, UNIVERSE_SPENDERS, UNIVERSE_TOKENS } from "@/config/universe.generated";
import { allowPublic, tooMany } from "@/lib/guard";
import { NOT_A_GUARANTEE, RISK_RULES, SCORE_EXCEPTIONS } from "@/lib/risk";
import { rpcBatch } from "@/lib/feeds/rpc";
import { contractState } from "@/lib/server/reports";
import { founderStake } from "@/lib/founderStake";
import { getStore } from "@/lib/server/store";
import { ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/*
 * GET /api/proof: what anyone can check about this deployment in one request: chain id and head from the RPC, the contracts
 * it relies on with whether code is there, QsafeReports parameters and totals read from the contract, the risk rules, the
 * token and spender lists with their build date, the token status and the build commit.
 */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 20, 600))) return tooMany();
  let chainId: number | null = null;
  let latest: number | null = null;
  const code: Record<string, boolean | null> = {};
  try {
    const targets = [PERMIT2, MULTICALL3, CONTRACTS.reports || "0x0000000000000000000000000000000000000000"];
    const r = await rpcBatch<string>([{ method: "eth_chainId", params: [] }, { method: "eth_blockNumber", params: [] }, ...targets.map((t) => ({ method: "eth_getCode", params: [t, "latest"] }))]);
    chainId = typeof r[0] === "string" ? Number(BigInt(r[0])) : null;
    latest = typeof r[1] === "string" ? Number(BigInt(r[1])) : null;
    code.permit2 = typeof r[2] === "string" && r[2].length > 2;
    code.multicall3 = typeof r[3] === "string" && r[3].length > 2;
    code.reports = CONTRACTS.reports ? typeof r[4] === "string" && r[4].length > 2 : null;
  } catch {
    // reported as nulls
  }
  const state = reportsLive() ? await contractState().catch(() => null) : null;
  return ok(
    {
      site: BRAND.url,
      chain: { expectedId: CHAIN.id, rpcChainId: chainId, latestBlock: latest, explorer: CHAIN.explorer },
      contracts: {
        permit2: { address: PERMIT2, hasCode: code.permit2 ?? null },
        multicall3: { address: MULTICALL3, hasCode: code.multicall3 ?? null },
        qsafeReports: reportsLive()
          ? { address: CONTRACTS.reports, deployBlock: CONTRACTS.deployBlock, deployTx: DEPLOYED.deployTx || null, hasCode: code.reports, founders: DEPLOYED.founders, founderStake: state ? founderStake(DEPLOYED.founders, state.reviewers, state.activeCount) : null, state }
          : { address: null, status: "not deployed yet", parameters: { ...PARAMS, bondWei: PARAMS.bondWei.toString(), stakeWei: PARAMS.stakeWei.toString(), quorum: QUORUM_RULE } },
      },
      reviewerPowers: reviewerPowers(),
      riskRules: RISK_RULES,
      scoreExceptions: SCORE_EXCEPTIONS,
      scoreNote: NOT_A_GUARANTEE,
      lists: { builtAt: UNIVERSE_META, tokens: UNIVERSE_TOKENS.length, stockTokens: UNIVERSE_TOKENS.filter((t) => t.kind === "stock").length, pricedTokens: UNIVERSE_TOKENS.filter((t) => t.feed).length, spenders: UNIVERSE_SPENDERS.length },
      token: { symbol: BRAND.symbol, address: TOKEN.isLive ? BRAND.ca : null, status: TOKEN.isLive ? "launched" : "not launched" },
      source: hasGithub ? BRAND.github : null,
      commit: process.env.VERCEL_GIT_COMMIT_SHA || process.env.SOURCE_COMMIT || process.env.NEXT_PUBLIC_COMMIT || null,
    },
    30,
  );
}
