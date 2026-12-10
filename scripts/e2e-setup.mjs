#!/usr/bin/env node
// Local end-to-end only. Prepares an anvil node (--chain-id 4663) for the browser run:
//   1. copies Permit2 and Multicall3 runtime code from Robinhood Chain to their canonical addresses;
//   2. puts the local test token (contracts/test/mocks/E2EToken.sol) at the listed USDG address, so the quick pass sees it;
//   3. deploys QsafeReports with three founders (anvil accounts 1-3) who stake;
//   4. gives the test wallet (anvil account 4) approvals: unlimited to a listed router, unlimited to Permit2, a Permit2
//      approval to account 5, and a capped approval to account 5 which account 5 then spends (the evidence transaction).
// Prints JSON with every address and hash. Refuses any RPC that is not on localhost.
//   node scripts/e2e-setup.mjs http://127.0.0.1:4983
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, encodeFunctionData, http, maxUint256, parseAbi } from "viem";
import { rpc as rh } from "./rhrpc.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:4983";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error("local RPC only");
const call = async (method, params = []) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
  if (r.error) throw new Error(`${method}: ${r.error.message}`);
  return r.result;
};
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const ROUTER = "0xcaf681a66d020601342297493863e78c959e5cb2";
const ACC = ["0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", "0x90F79bf6EB2c4f870365E785982E1f101E93b906", "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"];

for (const a of [PERMIT2, MULTICALL3]) {
  const code = await rh("eth_getCode", [a, "latest"]);
  if (!code || code.length < 10) throw new Error(`no code for ${a} on Robinhood Chain`);
  await call("anvil_setCode", [a, code]);
}
const tok = JSON.parse(readFileSync(fileURLToPath(new URL("../contracts/out/E2EToken.sol/E2EToken.json", import.meta.url)), "utf8"));
await call("anvil_setCode", [USDG, tok.deployedBytecode.object]);

const deployed = JSON.parse(execFileSync("node", [fileURLToPath(new URL("./deploy-anvil.mjs", import.meta.url)), url], { encoding: "utf8" }).trim().split("\n").pop());

const chain = { id: 4663, name: "anvil-4663", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [url] } } };
const pub = createPublicClient({ chain, transport: http(url) });
const send = async (from, to, data) => {
  const w = createWalletClient({ chain, transport: http(url), account: from });
  const hash = await w.sendTransaction({ to, data, account: from });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx failed ${hash}`);
  return hash;
};
const erc20 = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function transferFrom(address,address,uint256) returns (bool)"]);
const p2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
const me = ACC[4];
const other = ACC[5];
const tx = {};
tx.mint = await send(ACC[0], USDG, encodeFunctionData({ abi: erc20, functionName: "mint", args: [me, 5_000_000_000n] }));
tx.approveRouter = await send(me, USDG, encodeFunctionData({ abi: erc20, functionName: "approve", args: [ROUTER, maxUint256] }));
tx.approvePermit2 = await send(me, USDG, encodeFunctionData({ abi: erc20, functionName: "approve", args: [PERMIT2, maxUint256] }));
const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
tx.permit2Approve = await send(me, PERMIT2, encodeFunctionData({ abi: p2, functionName: "approve", args: [USDG, other, 2n ** 160n - 1n, exp] }));
tx.approveOther = await send(me, USDG, encodeFunctionData({ abi: erc20, functionName: "approve", args: [other, 1_000_000_000n] }));
tx.drain = await send(other, USDG, encodeFunctionData({ abi: erc20, functionName: "transferFrom", args: [me, other, 10_000_000n] }));
console.log(JSON.stringify({ ...deployed, token: USDG, wallet: me, spender: other, router: ROUTER, tx }));
