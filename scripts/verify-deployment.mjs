#!/usr/bin/env node
// Checks a QsafeReports deployment against this repository, using only the chain:
//   node scripts/verify-deployment.mjs --reports 0x… --tx 0x…
// 1. chain id is 4663; 2. the creation transaction carries this repository's compiled QsafeReports bytecode followed by
// constructor arguments, and created exactly that address; 3. BOND and REVIEWER_STAKE read from the contract equal the
// decoded arguments and src/config/contracts.ts PARAMS, and quorumOf(0..8) is the majority rule (2,2,2,2,3,3,4,4,5) the site
// states; 4. every founder in the arguments is registered as a reviewer, and src/config/contracts.ts DEPLOYED.founders (when
// filled) lists exactly them in order; 5. the contract's ETH balance equals credit + bonds + stakes (its accounting invariant).
// RPC: VERIFY_RPC_URL if set (any URL), otherwise the official Robinhood Chain RPC resolved over DNS-over-HTTPS.
// Exit code 0 only when every check passes.
import { readFileSync } from "node:fs";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, getAddress } from "viem";
import { rpc as rhRpc } from "./rhrpc.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), all[i + 1]]] : acc), []));
const URL_ = process.env.VERIFY_RPC_URL;
const rpc = URL_
  ? async (method, params = []) => {
      const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error(r.error.message);
      return r.result;
    }
  : rhRpc;
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/bytecode.json", import.meta.url)));
const abi = JSON.parse(readFileSync(new URL("../src/lib/contracts/reports-abi.json", import.meta.url)));
const cfg = readFileSync(new URL("../src/config/contracts.ts", import.meta.url), "utf8");
const want = {
  bond: BigInt(/bondWei: ([\d_]+)n/.exec(cfg)[1].replaceAll("_", "")),
  stake: BigInt(/stakeWei: ([\d_]+)n/.exec(cfg)[1].replaceAll("_", "")),
};
const cfgFounders = [...(/founders: \[([^\]]*)\]/.exec(cfg)?.[1] ?? "").matchAll(/0x[0-9a-fA-F]{40}/g)].map((m) => m[0].toLowerCase());

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
};
const read = async (fn, a = []) => decodeFunctionResult({ abi, functionName: fn, data: await rpc("eth_call", [{ to: reports, data: encodeFunctionData({ abi, functionName: fn, args: a }) }, "latest"]) });

const reports = args.reports && getAddress(args.reports);
if (!reports || !args.tx) {
  console.log("usage: verify-deployment.mjs --reports 0x… --tx 0x…");
  process.exit(2);
}
const chainId = Number(BigInt(await rpc("eth_chainId")));
check("chain id 4663 (Robinhood Chain)", chainId === 4663, `got ${chainId}`);
check("QsafeReports has code", ((await rpc("eth_getCode", [reports, "latest"])) ?? "0x").length > 2);
const tx = await rpc("eth_getTransactionByHash", [args.tx]);
const rc = await rpc("eth_getTransactionReceipt", [args.tx]);
check("creation tx created this address", !!rc && rc.status === "0x1" && rc.contractAddress && getAddress(rc.contractAddress) === reports, rc?.contractAddress ?? "no receipt");
const code = art.QsafeReports.toLowerCase();
const input = (tx?.input ?? "").toLowerCase();
check("creation bytecode equals this repository's QsafeReports", input.startsWith(code), `${(code.length - 2) / 2} bytes compiled`);
if (input.startsWith(code)) {
  const [bond, stake, founders] = decodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "address[]" }], `0x${input.slice(code.length)}`);
  check("constructor parameters equal src/config/contracts.ts", bond === want.bond && stake === want.stake, `bond ${bond} stake ${stake} founders ${founders.length}`);
  check("BOND / REVIEWER_STAKE read back", (await read("BOND")) === bond && (await read("REVIEWER_STAKE")) === stake);
  const qs = [];
  for (let n = 0n; n <= 8n; n++) qs.push(Number(await read("quorumOf", [n])));
  check("quorumOf is a majority of active reviewers, at least 2", qs.join(",") === "2,2,2,2,3,3,4,4,5", qs.join(","));
  if (cfgFounders.length) check("DEPLOYED.founders equals the constructor's founders", cfgFounders.join() === founders.map((f) => f.toLowerCase()).join(), `${cfgFounders.length} in config`);
  let named = 0;
  for (const f of founders) if (Number((await read("reviewers", [f]))[0]) !== 0) named++;
  check("every founder is registered as a reviewer", named === founders.length, `${named}/${founders.length}`);
}
const bal = BigInt(await rpc("eth_getBalance", [reports, "latest"]));
const sum = (await read("totalCredit")) + (await read("totalBonds")) + (await read("totalStakes"));
check("balance equals credit + bonds + stakes", bal === sum, `${bal} vs ${sum}`);
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
