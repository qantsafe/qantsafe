#!/usr/bin/env node
// Builds the token and spender lists QantSafe checks first, from the chain itself:
//   1. reads Approval events over evenly spaced 3,000-block windows of the last ~30 days (official RPC, paced);
//   2. ranks tokens and spenders by how often they appear;
//   3. reads every token's symbol/name/decimals/supply and the Robinhood stock-token proof (proxy code hash, ERC-1967 beacon slot,
//      minted supply) from the chain;
//   4. matches Chainlink USD feeds: stock tokens by the feed's own description, ETH/USDG by verified address;
//   5. labels spenders with their verified contract name from Sourcify (keyless) when one exists.
// Writes src/config/universe.generated.ts and ../referensi/universe-<date>.txt. Run: node scripts/build-universe.mjs
import { writeFileSync } from "node:fs";
import { decodeAbiParameters, encodeFunctionData, keccak256, parseAbi } from "viem";
import { rpc } from "./rhrpc.mjs";

const APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const STOCK = {
  proxyCodehash: "0x6c1fdd40002dcb440c7fff6a84171404d279ccb057803b65826f7546acd65630",
  beacon: "0xe10b6f6b275de231345c20d14ab812db62151b00",
  beaconSlot: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
};
// Non-stock tokens with a USD feed, matched by an address checked below (symbol + supply), never by ticker alone.
const FEED_BY_TOKEN = {
  "0x0bd7d308f8e1639fab988df18a8011f41eacad73": "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9", // WETH -> ETH / USD
  "0x5fc5360d0400a0fd4f2af552add042d716f1d168": "0x61B7e5650328764B076A108EFF5fa7282a1B9aD2", // USDG -> USDG / USD
};
// Stock tokens already proven by an earlier on-chain check; always included even when the spaced windows miss them.
const SEED_TOKENS = [
  "0x322f0929c4625ed5bad873c95208d54e1c003b2d", "0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec", "0xaf3d76f1834a1d425780943c99ea8a608f8a93f9",
  "0xc0d6457c16cc70d6790dd43521c899c87ce02f35", "0x2e0847e8910a9732eb3fb1bb4b70a580adad4fe3", "0x12f190a9f9d7d37a250758b26824b97ce941bf54",
  "0xe93237c50d904957cf27e7b1133b510c669c2e74", "0x117cc2133c37b721f49de2a7a74833232b3b4c0c", "0xd5f3879160bc7c32ebb4dc785f8a4f505888de68",
  "0x6330d8c3178a418788df01a47479c0ce7ccf450b", ...Object.keys(FEED_BY_TOKEN),
];
const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abi = parseAbi([
  "function symbol() view returns (string)",
  "function name() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function description() view returns (string)",
  "function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)",
]);
const enc = (fn) => encodeFunctionData({ abi, functionName: fn });
async function patient(method, params) {
  for (let k = 0; k < 8; k++) {
    try {
      return await rpc(method, params);
    } catch (e) {
      if (!/429|Too Many|timed out|timeout/i.test(String(e.message))) throw e;
      await sleep(2000 * (k + 1));
    }
  }
  throw new Error(`${method}: still busy after retries`);
}
async function str(to, fn) {
  try {
    const h = await patient("eth_call", [{ to, data: enc(fn) }, "latest"]);
    return decodeAbiParameters([{ type: "string" }], h)[0];
  } catch {
    return null;
  }
}
async function num(to, fn) {
  try {
    return BigInt(await patient("eth_call", [{ to, data: enc(fn) }, "latest"]));
  } catch {
    return null;
  }
}

const head = parseInt(await patient("eth_blockNumber", []), 16);
const WINDOWS_N = Number(process.env.WINDOWS_N ?? 24);
const SPAN = 26_000_000; // about 30 days at ~10 blocks per second
const tokens = new Map();
const spenders = new Map();
let logsSeen = 0;
const windows = [];
for (let i = 0; i < WINDOWS_N; i++) {
  const to = head - Math.floor((SPAN * i) / WINDOWS_N);
  const from = to - 2_999;
  let logs;
  try {
    logs = await patient("eth_getLogs", [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [APPROVAL] }]);
  } catch (e) {
    console.error(`window ${from}-${to}: ${e.message}`);
    continue;
  }
  windows.push([from, to, logs.length]);
  for (const l of logs) {
    if (l.topics.length !== 3) continue; // ERC-721 Approval has the token id indexed too
    logsSeen++;
    const t = l.address.toLowerCase();
    tokens.set(t, (tokens.get(t) ?? 0) + 1);
    const s = `0x${l.topics[2].slice(26)}`;
    spenders.set(s, (spenders.get(s) ?? 0) + 1);
  }
  console.error(`window ${i + 1}/${WINDOWS_N}: ${logs.length} logs`);
  await sleep(1200);
}

const ranked = [...tokens.entries()].sort((a, b) => b[1] - a[1]);
const candidates = [...new Set([...SEED_TOKENS, ...ranked.slice(0, Number(process.env.TOP_TOKENS ?? 70)).map(([t]) => t)])];

const feeds = await (await fetch("https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json")).json();
const equityFeed = new Map();
for (const f of feeds) {
  const m = /^(?:Robinhood )?([A-Z.]+) ?[/-] ?USD$/.exec(f.name ?? "");
  if (m) equityFeed.set(m[1], f.proxyAddress);
}

const outTokens = [];
for (const t of candidates) {
  const code = await patient("eth_getCode", [t, "latest"]);
  if (!code || code === "0x") continue;
  const [symbol, name, decimals, supply] = [await str(t, "symbol"), await str(t, "name"), await num(t, "decimals"), await num(t, "totalSupply")];
  if (symbol === null || decimals === null || decimals > 36n) continue;
  const beacon = `0x${(await patient("eth_getStorageAt", [t, STOCK.beaconSlot, "latest"])).slice(-40)}`;
  const stock = keccak256(code) === STOCK.proxyCodehash && beacon === STOCK.beacon && (supply ?? 0n) > 0n;
  let feed = null;
  let feedDescription = null;
  const candidateFeed = stock ? equityFeed.get(symbol) : FEED_BY_TOKEN[t];
  if (candidateFeed) {
    const d = await str(candidateFeed, "description");
    const dec = await num(candidateFeed, "decimals");
    const okDesc = stock ? d && new RegExp(`\\b(RH)?${symbol.replace(".", "\\.")}\\b`).test(d) : Boolean(d);
    if (okDesc && dec === 8n) {
      feed = candidateFeed;
      feedDescription = d;
    }
  }
  // Names of tokens without a feed are third-party data and are read live by the site, not stored in the repository.
  // Stock tokens without a feed keep only their symbol (their long names are read live like any other token name).
  const keepName = stock || Boolean(feed);
  outTokens.push({ address: t, symbol: keepName ? symbol : "", name: feed ? (name ?? symbol) : keepName ? symbol : "", decimals: Number(decimals), kind: stock ? "stock" : "token", feed, feedDescription, seenApprovals: tokens.get(t) ?? 0 });
  await sleep(150);
}

const rankedSp = [...spenders.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP_SPENDERS ?? 40));
if (!rankedSp.some(([s]) => s === PERMIT2)) rankedSp.unshift([PERMIT2, spenders.get(PERMIT2) ?? 0]);
const outSpenders = [];
for (const [s, n] of rankedSp) {
  const code = await patient("eth_getCode", [s, "latest"]);
  let label = null;
  if (code && code !== "0x") {
    try {
      const r = await fetch(`https://sourcify.dev/server/v2/contract/4663/${s}?fields=compilation`);
      if (r.ok) label = (await r.json()).compilation?.name ?? null;
    } catch {
      // unlabelled
    }
  }
  outSpenders.push({ address: s, isContract: Boolean(code && code !== "0x"), label: s === PERMIT2 ? "Permit2" : label, seenApprovals: n });
  await sleep(200);
}

const date = new Date().toISOString();
const ts = `// Generated by scripts/build-universe.mjs on ${date} from Robinhood Chain (head block ${head}).
// Read: ${windows.length} windows of 3,000 blocks over the last ~30 days, ${logsSeen} ERC-20 Approval events.
// Every entry was read from the chain; stock tokens passed the proxy code hash + official beacon + minted supply check.
// Do not edit by hand: re-run the script.

export type UniverseToken = { address: \`0x\${string}\`; symbol: string; name: string; decimals: number; kind: "stock" | "token"; feed: \`0x\${string}\` | null; feedDescription: string | null; seenApprovals: number };
export type UniverseSpender = { address: \`0x\${string}\`; isContract: boolean; label: string | null; seenApprovals: number };

export const UNIVERSE_META = ${JSON.stringify({ generatedAt: date, headBlock: head, windows: windows.length, windowSize: 3000, approvalsSeen: logsSeen })} as const;

export const UNIVERSE_TOKENS: UniverseToken[] = ${JSON.stringify(outTokens, null, 1)};

export const UNIVERSE_SPENDERS: UniverseSpender[] = ${JSON.stringify(outSpenders, null, 1)};
`;
writeFileSync(new URL("../src/config/universe.generated.ts", import.meta.url), ts);
const txt = [`Universe check ${date}, head ${head}`, `windows: ${windows.map((w) => `${w[0]}-${w[1]}:${w[2]}`).join(" ")}`, "", "TOKENS", ...outTokens.map((t) => `${t.address} ${t.symbol} "${t.name}" dec ${t.decimals} ${t.kind} feed ${t.feed ?? "-"} "${t.feedDescription ?? ""}" seen ${t.seenApprovals}`), "", "SPENDERS", ...outSpenders.map((s) => `${s.address} contract=${s.isContract} label=${s.label ?? "-"} seen ${s.seenApprovals}`)].join("\n");
writeFileSync(new URL(`../../referensi/universe-${date.slice(0, 10)}.txt`, import.meta.url), txt + "\n");
console.log(`tokens ${outTokens.length} (stock ${outTokens.filter((t) => t.kind === "stock").length}, with feed ${outTokens.filter((t) => t.feed).length}), spenders ${outSpenders.length}`);
