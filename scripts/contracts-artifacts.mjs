#!/usr/bin/env node
// Copies the QsafeReports ABI and creation bytecode from the forge build (contracts/out) into src/lib/contracts/ for the site,
// the local deploy tool, the anvil deploy script and verify-deployment, and prints the sha256 of the creation code.
// Run after `forge build` in contracts/.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const j = JSON.parse(readFileSync(join(root, "contracts", "out", "QsafeReports.sol", "QsafeReports.json"), "utf8"));
const bytecode = j.bytecode.object;
mkdirSync(join(root, "src", "lib", "contracts"), { recursive: true });
writeFileSync(join(root, "src", "lib", "contracts", "reports-abi.json"), JSON.stringify(j.abi) + "\n");
writeFileSync(join(root, "src", "lib", "contracts", "bytecode.json"), JSON.stringify({ QsafeReports: bytecode }) + "\n");
const sha = createHash("sha256").update(Buffer.from(bytecode.slice(2), "hex")).digest("hex");
console.log(`QsafeReports creation code ${bytecode.length / 2 - 1} bytes, sha256 ${sha}`);
