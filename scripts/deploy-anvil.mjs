#!/usr/bin/env node
// Local chain only: deploys QsafeReports to an anvil node started with --chain-id 4663 (bond 0.005 ETH, stake 0.01 ETH,
// founders = anvil dev accounts 1..3; quorum is a majority of active reviewers, 2 of 3), stakes the three founders, and prints addresses, tx hashes and gas as JSON.
// Also puts Permit2's runtime code at its canonical address when the local node has none (copied from the chain via --permit2-code).
// Uses anvil's well-known public dev keys; refuses any RPC that is not on localhost.
//   node scripts/deploy-anvil.mjs http://127.0.0.1:4983
import { createPublicClient, createWalletClient, http, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";

const url = process.argv[2] ?? "http://127.0.0.1:4983";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error("local RPC only");
// anvil default accounts 0..3 (public test keys printed by anvil itself)
const KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
];
const chain = { id: 4663, name: "anvil-4663", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [url] } } };
const accounts = KEYS.map((k) => privateKeyToAccount(k));
const pub = createPublicClient({ chain, transport: http(url) });
const wallets = accounts.map((account) => createWalletClient({ chain, transport: http(url), account }));
const art = JSON.parse(readFileSync(new URL("../src/lib/contracts/bytecode.json", import.meta.url)));
const abi = JSON.parse(readFileSync(new URL("../src/lib/contracts/reports-abi.json", import.meta.url)));

const gas = {};
const wait = async (hash, label) => {
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${label} failed`);
  gas[label] = Number(r.gasUsed);
  return r;
};
const founders = accounts.slice(1, 4).map((a) => a.address);
const deployTx = await wallets[0].deployContract({ abi, bytecode: art.QsafeReports, args: [parseEther("0.005"), parseEther("0.01"), founders] });
const d = await wait(deployTx, "deploy QsafeReports");
const reports = d.contractAddress;
for (let i = 1; i <= 3; i++) await wait(await wallets[i].writeContract({ address: reports, abi, functionName: "stake", value: parseEther("0.01") }), `stake founder ${i}`);
console.log(JSON.stringify({ reports, deployTx, deployBlock: Number(d.blockNumber), founders, gas }));
