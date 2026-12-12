# QantSafe

A swap or deposit on Robinhood Chain usually starts with a token approval, often for an unlimited amount, and the approval stays in place after the swap. QantSafe lists the approvals any address has given (ERC-20 `approve` and Permit2), reads each one live from the chain, prices what the spender could still take with Chainlink feeds, and scores it with a formula anyone can read. The owner can then revoke from their own wallet. Bonded reports about spenders are written for the QsafeReports contract, which is not deployed yet: until it is, no report exists.

The token approvals you gave on Robinhood Chain, with a risk score you can read. Revoke them in as few confirmations as your wallet allows.

## Read this before anything else

This repository is the working code behind https://qantsafe.xyz (X: https://x.com/qantsafe).

- **What runs today.** Checking any address needs no wallet: a quick pass over listed tokens and spenders, a log scan of Permit2 and of the tokens the address holds or approved, live rows with value, age and score, a revoke preview (the chain estimates the exact calls from the checked address), and revoking from the owner's wallet (EIP-5792 batch when the wallet supports it, otherwise one confirmation per call; Permit2 `lockdown` for many pairs at once).
- **Live data.** Every number comes from Robinhood Chain when a check runs: allowances, balances and contract code from the chain RPC, prices from Chainlink feeds on the chain, published source from Sourcify (and Blockscout when a key is configured). Nothing is typed in by hand.
- **The contract is not deployed yet.** `QsafeReports` (bonded reports, bonded disputes, a staked reviewer quorum) is written and tested in `contracts/`. Until it is deployed, the site shows "not deployed yet" and no report exists. When it is live, the three founding reviewers are team wallets. There is no fixed quorum: every vote (on a report, an admission or a removal) needs a majority of the reviewers active when it opens, floor(n / 2) + 1 and never fewer than 2, and that count and the set of reviewers allowed to vote are fixed when the vote opens. With the three founders staked the quorum is 2, so until outside reviewers are admitted (by that same majority) every decision is the team's; the quorum grows as outside reviewers become active (3 of 4, 3 of 5), and while team wallets are a majority of the active reviewers the team still decides alone. Stakes are never slashed; a stake is returned 7 days after leaving, also after a removal. The site states this wherever reviewers appear.
- **Planned, not built.** A spender reach view, alerts for an address, NFT approvals and a browser extension. They are listed on `/roadmap` as planned.
- **What nothing here claims.** A low score or a green result is not a security guarantee: a low score means none of the published rules matched, not that the approval cannot be misused. Token names and symbols outside the proven list are read from each token's own contract and shown as data, not checked. A report is a claim by its reporter until reviewers decide. QantSafe checks today's risk, token approvals, and makes no post-quantum claim. `$QSAFE` has no promised value.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router): the check, spender and report pages, `/api/quick`, `/api/scan`, `/api/allowances`, `/api/proof` and the read relay `/api/rpc`. |
| `src/components/` | Interface components: the address check, report actions, the wallet dialog. |
| `src/config/` | `brand.ts` (name, ticker, token address, links), `contracts.ts` (QsafeReports address and parameters), `chainfacts.ts`, and the generated token and spender lists. |
| `src/lib/` | Log windows, approval parsing, the risk score, the relay rules, rate limits, and the server reads (`src/lib/server/`). The tested logic lives here. |
| `contracts/` | `src/QsafeReports.sol` and Foundry tests (unit, hostile, fuzz, invariant, fork). `test/mocks/` holds a token used only by local runs. |
| `scripts/` | `verify-deployment`, the contract artifact builder, the token list builder, the explorer kit writer, local chain setup and the browser run. |
| `public/` | Brand mark and wallet logos. |

## Run the tests

Node.js 20 or newer.

```
npm install
npm run typecheck
npm test
```

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test
forge test --match-contract Fork --fork-url https://rpc.mainnet.chain.robinhood.com
```

The browser run needs a local chain and the `playwright` package (not a dependency of the site): start `anvil --chain-id 4663 --port 4983`, run `node scripts/e2e-setup.mjs http://127.0.0.1:4983 > e2e.json`, build and start the site with `NEXT_PUBLIC_ROBINHOOD_RPC_URL` and `ROBINHOOD_RPC_URL` set to that node and `NEXT_PUBLIC_QSAFE_LOCAL_REPORTS` set to the printed `reports` address, then run `node scripts/e2e-browser.mjs e2e.json`.

### What was checked for this snapshot

- 2026-12-12 (UTC), Node.js 25.8.2, forge 1.5.1: `npm run typecheck` exit 0; `npm test` 64 pass / 0 fail; `next build` 30 routes; `forge test` (without the fork suite) 55 passed: 29 unit, hostile and fuzz tests in `QsafeReports.t.sol`, 19 quorum tests in `QsafeQuorum.t.sol`, 7 invariants in `QsafeInvariant.t.sol`.
- Earlier on 2026-12-12, before the brand files were added: `verify-deployment` 9/9 PASS against a local deployment and the browser run 49/49 PASS on a local chain (wallet dialog, check, preview, sequential and batched revoke, report, dispute, votes, resolve, withdraw, reviewer admission and the majority quorum). Not re-run for this snapshot, nor the fork suite.
- Not run: a deployment on Robinhood Chain (the contract is not deployed yet).

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:4963. Checking addresses works with no configuration, on public endpoints. Without `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (32 hex characters) the wallet dialog shows WalletConnect as "Not configured on this site yet"; without `KV_REST_API_URL` and `KV_REST_API_TOKEN` each server instance caches log windows in memory; without `BLOCKSCOUT_API_KEY` (`proapi_…`) published source is checked on Sourcify only.

## Contracts

| Contract | Address | Explorer |
|---|---|---|
| QsafeReports | not deployed yet | — |

QsafeReports records reports about spenders. A report carries an ETH bond and a transaction hash as evidence; within 72 hours anyone except the reporter can dispute it with the same bond; reviewers who were active when the report was filed vote, and `resolve` works once a side has the report's quorum (`quorumFor(id)`: a majority of the reviewers active at filing, at least 2) and more votes than the other side, and the 72-hour wait has passed. A report filed while fewer than two reviewers are active can only expire. Upheld: the reporter gets both bonds. Rejected with a dispute: the disputer gets both. Rejected without a dispute: the bond goes to the burn address. After 30 days without a decision anyone can expire the report and both bonds return. Reviewers stake ETH, are admitted or removed by a majority of the reviewers active when that vote opened (a reviewer never votes on their own removal; an admission or removal vote that has not passed within 30 days starts again from zero), and get their stake back 7 days after leaving, also when removed: stakes are never slashed. Payouts are credited and withdrawn by their owner. The contract has no owner, no admin, no fee, no pause and no upgrade; the ETH it holds is only bonds, stakes and credits, and a test checks that its balance always equals their sum. It uses `block.timestamp` only (on this chain `block.number` inside the EVM is the parent chain's number).

## Verify a deployment

```
npm run verify-deployment -- --reports 0x… --tx 0x…
```

The script reads the creation transaction on Robinhood Chain, checks that it carries the bytecode built from this repository and created that address, decodes the constructor arguments and compares them with `src/config/contracts.ts`, reads them back from the contract, checks every founding reviewer is registered and that the balance equals credit + bonds + stakes. It prints PASS or FAIL per check and exits 0 only when all pass. `node scripts/explorer-kit.mjs --reports 0x… --tx 0x… --out <dir>` writes the standard JSON input and constructor arguments for Blockscout.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- Robinhood Chain RPC (official endpoint, with two public fallbacks for reads): allowances, balances, code, receipts and logs. Measured on 2026-12-10: one address and one value per topic allows 10,000,000 blocks per `eth_getLogs`, at most 10,000 logs per answer, and the node keeps no historical state.
- Finished log windows are cached for 30 days, the newest window for two minutes. A window over the log limit is split down to 500 blocks; a range that still fails is shown on the page as a gap, never skipped silently.
- Coverage: Permit2 approvals for any token; ERC-20 approvals of listed tokens the address holds, tokens found by the quick pass or the Permit2 scan, and tokens the visitor adds. An approval of a token outside all of those is not found.
- Chainlink feeds on Robinhood Chain price tokens that have one; others show "not priced".
- Sourcify (and Blockscout with a key) for published source. A contract name published with the source is chosen by whoever deployed it and is shown as self-declared; only the spender list in `src/config/universe.generated.ts` gives labels.
- Some tokens give Permit2 an unlimited allowance in their own code (`approve` reverts with `Permit2AllowanceIsFixedAtInfinity`); those rows are marked not revocable and scored 0.
- The token and spender lists are rebuilt with `npm run universe` from recent Approval events.

## Token

$QSAFE is the QantSafe token on Robinhood Chain. Contract address: announced on https://qantsafe.xyz/token at launch. It has no promised value. Token features (holders choosing which tokens join the quick-pass list, holder alerts) are a Concept, not built.

## Deploy your own

1. Import the repository into a Next.js host (framework preset Next.js, root `./`).
2. Optional environment variables (names and formats only):

| Variable | What it is for | Format |
|---|---|---|
| `ROBINHOOD_RPC_URL` | Private RPC for server reads | https URL |
| `NEXT_PUBLIC_ROBINHOOD_RPC_URL` | RPC for the browser (and server fallback) | https URL |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | WalletConnect in the wallet dialog | 32 hex characters |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Shared cache and rate limits (Redis REST) | https URL / token |
| `STORE_KEY_PREFIX` | Key prefix in that store | text, default `qantsafe:` |
| `BLOCKSCOUT_API_KEY` | Second source for published contract source | `proapi_…` |

3. After the deploy, `/` answers 200, `/api/health` shows chain id 4663 and `/api/proof` lists Permit2 and Multicall3 with code.
4. Contract: `npm run contracts:artifacts`, then `npm start` and open `http://localhost:4963/deploy` (local only; a 404 on any other host). The constructor takes `(bond, reviewerStake, founders[])`; the page passes the values in `src/config/contracts.ts` (0.005 ETH, 0.01 ETH) and the founder wallets you paste (at least 2; three planned). Put the address, block, transaction and founders into `DEPLOYED` in `src/config/contracts.ts`, run `npm run verify-deployment`, and have each founder call `stake()`.

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test` and `npm run build`, and `bash setup.sh && forge test` in `contracts/` before opening a pull request. For a bug, open an issue with the expected and actual behavior and minimal steps. Keep private keys, seed phrases and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contract, the API routes, the read relay and how revoke transactions are built are in scope; wallets, RPC providers, explorers and launchpads are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Inter and JetBrains Mono are self-hosted under the SIL Open Font License (`src/fonts/OFL-*.txt`). Wallet logos in `public/wallets/` belong to their projects and are used only to identify each wallet. The QantSafe name, logo and artwork belong to the project and are not licensed for reuse as a brand.
