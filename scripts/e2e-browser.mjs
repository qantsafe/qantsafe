import { chromium } from "playwright";
import { readFileSync } from "node:fs";
// Usage: node scripts/e2e-setup.mjs http://127.0.0.1:4983 > e2e.json, build and start the site against that node (see the
// internal notes), then: node scripts/e2e-browser.mjs e2e.json (needs playwright and a local Chrome).
const E = JSON.parse(readFileSync(process.argv[2] ?? "e2e.json", "utf8"));
const BASE = "http://localhost:4963";
const ANVIL = "http://127.0.0.1:4983";
const results = [];
const ok = (name, cond, detail = "") => { results.push([cond ? "PASS" : "FAIL", name, detail]); console.log(cond ? "PASS" : "FAIL", name, detail); };
const rpc = async (method, params = []) => (await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json())).result;

const wallet = (acct, batch) => `(() => {
  const ANVIL = ${JSON.stringify(ANVIL)}; const acct = ${JSON.stringify(acct)}; const batch = ${batch};
  const calls = {}; let n = 0;
  const fwd = async (method, params) => { const r = await fetch(ANVIL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json()); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code, data: r.error.data }); return r.result; };
  const mm = { isMetaMask: true, on() {}, removeListener() {}, async request({ method, params }) {
    window.__log = window.__log || []; window.__log.push(method);
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [acct];
    if (method === "eth_chainId") return "0x1237";
    if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain" || method === "wallet_revokePermissions") return null;
    if (method === "wallet_getCapabilities") { if (!batch) throw Object.assign(new Error("not supported"), { code: 4200 }); return { "0x1237": { atomic: { status: "supported" } } }; }
    if (method === "wallet_sendCalls") { const id = "b" + (++n); const hashes = []; for (const c of params[0].calls) hashes.push(await fwd("eth_sendTransaction", [{ from: acct, to: c.to, data: c.data }])); calls[id] = hashes; window.__batches = (window.__batches || 0) + 1; return { id }; }
    if (method === "wallet_getCallsStatus") { const hashes = calls[params[0]]; const receipts = []; for (const h of hashes) receipts.push(await fwd("eth_getTransactionReceipt", [h])); return { status: 200, receipts: receipts.map((r) => ({ transactionHash: r.transactionHash, status: r.status })) }; }
    if (method === "eth_sendTransaction") { window.__sent = (window.__sent || 0) + 1; return fwd(method, [{ ...params[0], from: acct }]); }
    return fwd(method, params || []);
  } };
  const ph = { isPhantom: true, on() {}, removeListener() {}, async request() { throw new Error("no"); } };
  const announce = () => {
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "1", name: "MetaMask", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", rdns: "io.metamask" }, provider: mm }) }));
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "2", name: "Phantom", icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>", rdns: "app.phantom" }, provider: ph }) }));
  };
  window.addEventListener("eip6963:requestProvider", announce); announce();
})();`;

// Anvil dev account 6: an outside reviewer who applies after report 0 is filed (majority-of-active quorum path).
const OUTSIDER = "0x976EA74026E726554dB657fA54763abd0C3a0aa9";
const txLine = async (page) => {
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  return page.locator("[data-testid=tx-line]").first().textContent();
};
const browser = await chromium.launch({ channel: "chrome" });
async function actor(acct, batch = false, width = 1280) {
  // bypassCSP: the site's CSP forbids eval, which Playwright's waitForFunction polling needs; the page itself is unchanged.
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, bypassCSP: true });
  await ctx.addInitScript(wallet(acct, batch));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  return { ctx, page };
}
async function connect(page) {
  await page.click(".qs-header .qs-navconnect");
  await page.waitForSelector(".qs-modal-box");
  const phantomDisabled = await page.locator(".qs-wrow", { hasText: "Phantom" }).first().evaluate((el) => el.disabled || el.getAttribute("aria-disabled") === "true");
  await page.locator(".qs-wrow", { hasText: "MetaMask" }).first().click();
  await page.waitForSelector(".qs-acct", { timeout: 15000 });
  return phantomDisabled;
}
const headerFits = async (page) => page.evaluate(() => { const h = document.querySelector(".qs-header-card"); return h.scrollWidth <= h.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1; });

// 1. Dialog, connect, header widths
{
  const { ctx, page } = await actor(E.wallet);
  for (const w of [360, 390, 768, 1024, 1440]) { await page.setViewportSize({ width: w, height: 800 }); await page.goto(BASE + "/"); ok(`header fits before connect @${w}`, await headerFits(page)); }
  await page.setViewportSize({ width: 1280, height: 900 });
  const phantomDisabled = await connect(page);
  ok("Phantom shown disabled", phantomDisabled);
  ok("address chip shows", (await page.locator(".qs-acct").textContent()).toLowerCase().includes(E.wallet.slice(2, 5).toLowerCase()));
  for (const w of [360, 390, 768, 1024, 1440]) { await page.setViewportSize({ width: w, height: 800 }); await page.reload(); await page.waitForSelector(".qs-acct"); ok(`header fits after connect @${w}`, await headerFits(page)); }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click(".qs-acct");
  ok("menu has balance", (await page.locator("[data-testid=account-balance]").textContent()).includes("ETH"));
  await page.locator(".qs-menu-item", { hasText: "Disconnect" }).click();
  ok("disconnect returns Connect button", await page.locator(".qs-header .qs-navconnect").isVisible());
  await ctx.close();
}

// 2. Check + revoke (sequential, then EIP-5792 batch)
{
  const { ctx, page } = await actor(E.wallet);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/address/${E.wallet.toLowerCase()}`);
  await page.waitForFunction(() => document.querySelector("[data-testid=check-phase]")?.textContent?.includes("finished"), null, { timeout: 120000 });
  const rows = await page.locator("[data-testid=approval-row]").allTextContents();
  ok("4 live approvals found", rows.length === 4, String(rows.length));
  ok("listed router label shown", rows.some((r) => r.includes("SwapRouter02")));
  ok("Permit2 row to a wallet flagged", rows.some((r) => r.includes("via Permit2") && r.includes("wallet, no contract code")));
  ok("allowance changed since shown", rows.some((r) => r.includes("changed since")));
  ok("approved N days ago shown", rows.some((r) => r.includes("approved today")));
  // tick router + permit2 rows
  const boxes = page.locator("[data-testid=approval-row]");
  for (let i = 0; i < 4; i++) { const t = await boxes.nth(i).textContent(); if (t.includes("SwapRouter02") || t.includes("via Permit2")) await boxes.nth(i).locator("input[type=checkbox]").check(); }
  await page.click("[data-testid=preview-revoke]");
  await page.waitForSelector("[data-testid=preview-box]");
  const pv = await page.locator("[data-testid=preview-box]").textContent();
  ok("preview estimates both calls", (pv.match(/gas/g) || []).length >= 2 && !pv.includes("refused"), pv.slice(0, 160));
  await page.click("[data-testid=revoke]");
  await page.waitForFunction(() => { const q = document.querySelector("[data-testid=revoke-queue]"); return q && !/waiting|sent/.test(q.textContent); }, null, { timeout: 60000 });
  ok("sequential revoke done", !(await page.locator("[data-testid=revoke-queue]").textContent()).includes("failed"), await page.locator("[data-testid=revoke-queue]").textContent());
  await page.waitForTimeout(1500);
  ok("2 rows left after revoke", (await page.locator("[data-testid=approval-row]").count()) === 2);
  ok("two wallet transactions sent", (await page.evaluate(() => window.__sent)) === 2);
  await ctx.close();
}
{
  const { ctx, page } = await actor(E.wallet, true);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/address/${E.wallet.toLowerCase()}`);
  await page.waitForFunction(() => document.querySelector("[data-testid=check-phase]")?.textContent?.includes("finished"), null, { timeout: 120000 });
  const n = await page.locator("[data-testid=approval-row]").count();
  for (let i = 0; i < n; i++) await page.locator("[data-testid=approval-row]").nth(i).locator("input[type=checkbox]").check();
  await page.click("[data-testid=revoke]");
  await page.waitForFunction(() => { const q = document.querySelector("[data-testid=revoke-queue]"); return q && /done|failed/.test(q.textContent); }, null, { timeout: 60000 });
  ok("EIP-5792 batch used once", (await page.evaluate(() => window.__batches)) === 1);
  await page.waitForTimeout(1500);
  ok("no approvals left", (await page.locator("[data-testid=approval-row]").count()) === 0);
  await ctx.close();
}

// 3. Report, dispute, votes, resolve, withdraw
{
  const { ctx, page } = await actor(E.wallet);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/spender/${E.spender.toLowerCase()}`);
  await page.fill("[data-testid=file-report] input", E.tx.drain);
  await page.waitForSelector("[data-testid=evidence-result]");
  const ev = await page.locator("[data-testid=evidence-result]").textContent();
  ok("evidence check links spender", ev.includes("the spender sent the transaction") && ev.includes("can file"), ev);
  await page.fill("[data-testid=file-report] textarea", "Local run: spender moved 10 LTD with transferFrom.");
  await page.locator("[data-testid=file-report] button").click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  ok("report filed", (await page.locator("[data-testid=tx-line]").textContent()).includes("Done"));
  // bad evidence is refused by the site
  await page.waitForTimeout(2000);
  await page.goto(`${BASE}/spender/${E.router}`);
  await page.fill("[data-testid=file-report] input", E.tx.mint);
  await page.waitForSelector("[data-testid=evidence-result]");
  ok("unrelated evidence not offered", (await page.locator("[data-testid=evidence-result]").textContent()).includes("does not file") && (await page.locator("[data-testid=file-report] button").isDisabled()));
  await ctx.close();
}
const reportsPage = async () => { const { ctx, page } = await actor("0x0000000000000000000000000000000000000001"); await page.goto(BASE + "/reports"); const t = await page.locator("main").textContent(); await ctx.close(); return t; };
ok("reports page lists report 0 open", (await reportsPage()).includes("Reported, not resolved"));
{
  const { ctx, page } = await actor("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/report/0`);
  await page.fill("[data-testid=report-controls] input", "Local run dispute note.");
  await page.locator("[data-testid=report-controls] button", { hasText: "Dispute" }).click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  ok("dispute filed", (await page.locator("[data-testid=tx-line]").textContent()).includes("Done"));
  await ctx.close();
}
// An outsider applies and two founders admit it (3 active: quorum 2). It becomes active only after 72 h, after report 0 was filed.
{
  const { ctx, page } = await actor(OUTSIDER);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/reports`);
  await page.locator("[data-testid=reviewer-actions] button", { hasText: "and apply" }).click();
  ok("outsider staked and applied", (await txLine(page)).includes("Done"));
  await ctx.close();
}
for (const f of E.founders.slice(0, 2)) {
  const { ctx, page } = await actor(f);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/reports`);
  await page.locator("[data-testid=reviewer-actions] button", { hasText: "Vote to admit" }).first().click();
  ok(`admission vote by founder ${f.slice(0, 6)}`, (await txLine(page)).includes("Done"));
  await ctx.close();
}
{
  const { ctx, page } = await actor("0x0000000000000000000000000000000000000001");
  await page.goto(`${BASE}/report/0`);
  const t = await page.locator("main").textContent();
  ok("report 0 states its snapshot quorum (2 of 3)", t.includes("quorum 2: a majority of the 3 reviewers active when it was filed"), t.match(/quorum[^)]*\)/)?.[0]);
  await ctx.close();
}
for (const f of E.founders.slice(0, 2)) {
  const { ctx, page } = await actor(f);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/report/0`);
  await page.locator("[data-testid=report-controls] button", { hasText: "Vote: uphold" }).click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  ok(`vote by founder ${f.slice(0, 6)}`, (await page.locator("[data-testid=tx-line]").textContent()).includes("Done"));
  await ctx.close();
}
{
  const { ctx, page } = await actor("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/report/0`);
  await page.locator("[data-testid=report-controls] button", { hasText: "Resolve" }).click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  const early = await page.locator("[data-testid=tx-line]").textContent();
  ok("resolve before 72 h refused in words", early.includes("72-hour review wait"), early);
  await rpc("evm_increaseTime", [72 * 3600 + 5]);
  await rpc("evm_mine", []);
  {
    // The outsider is active now, but it was not when report 0 was filed: the contract refuses its vote, and the site says why.
    const o = await actor(OUTSIDER);
    await o.page.goto(BASE + "/");
    await connect(o.page);
    await o.page.goto(`${BASE}/report/0`);
    await o.page.locator("[data-testid=report-controls] button", { hasText: "Vote: uphold" }).click();
    const t = await txLine(o.page);
    ok("reviewer activated after filing cannot vote on report 0", t.includes("not an active reviewer when the report was filed"), t);
    await o.ctx.close();
  }
  await page.reload();
  await page.locator("[data-testid=report-controls] button", { hasText: "Resolve" }).click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  ok("resolve after 72 h", (await page.locator("[data-testid=tx-line]").textContent()).includes("Done"));
  await page.waitForTimeout(2500);
  await page.goto(`${BASE}/report/0`);
  ok("report shows upheld (team-run label)", (await page.locator("main").textContent()).includes("Upheld by reviewers (run by the team)"));
  await ctx.close();
}
{
  const { ctx, page } = await actor(E.wallet);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/reports`);
  await page.locator("button", { hasText: "Withdraw" }).click();
  await page.waitForFunction(() => /Done|refuse|fail/i.test(document.querySelector("[data-testid=tx-line]")?.textContent ?? ""), null, { timeout: 60000 });
  ok("reporter withdrew 0.01 ETH", (await page.locator("[data-testid=tx-line]").textContent()).includes("Done"));
  await ctx.close();
}
// 4. Report 1 is filed with 4 active reviewers: quorum 3, so two founders are not enough.
{
  const { ctx, page } = await actor(E.wallet);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/spender/${E.spender.toLowerCase()}`);
  await page.fill("[data-testid=file-report] input", E.tx.drain);
  await page.waitForSelector("[data-testid=evidence-result]");
  await page.fill("[data-testid=file-report] textarea", "Local run: second report, four active reviewers.");
  await page.locator("[data-testid=file-report] button").click();
  ok("report 1 filed", (await txLine(page)).includes("Done"));
  await ctx.close();
}
{
  const { ctx, page } = await actor("0x0000000000000000000000000000000000000001");
  await page.goto(`${BASE}/reports`);
  const box = await page.locator("[data-testid=reports-state]").textContent();
  ok("reports page shows 4 active reviewers, quorum 3", box.includes("4 / 3"), box);
  await page.goto(`${BASE}/report/1`);
  const t = await page.locator("main").textContent();
  ok("report 1 states quorum 3 of 4", t.includes("quorum 3: a majority of the 4 reviewers active when it was filed"), t.match(/quorum[^)]*\)/)?.[0]);
  await ctx.close();
}
for (const f of [...E.founders.slice(0, 2), OUTSIDER]) {
  const { ctx, page } = await actor(f);
  await page.goto(BASE + "/");
  await connect(page);
  await page.goto(`${BASE}/report/1`);
  if (f === OUTSIDER) {
    await rpc("evm_increaseTime", [72 * 3600 + 5]);
    await rpc("evm_mine", []);
    await page.reload();
    await page.locator("[data-testid=report-controls] button", { hasText: "Resolve" }).click();
    const t = await txLine(page);
    ok("two of four votes do not resolve report 1", t.includes("neither side has a quorum"), t);
    await page.reload();
  }
  await page.locator("[data-testid=report-controls] button", { hasText: "Vote: uphold" }).click();
  ok(`report 1 vote by ${f.slice(0, 6)}`, (await txLine(page)).includes("Done"));
  if (f === OUTSIDER) {
    await page.waitForTimeout(2000);
    await page.goto(`${BASE}/report/1`);
    await page.locator("[data-testid=report-controls] button", { hasText: "Resolve" }).click();
    ok("third vote reaches quorum 3, report 1 resolves", (await txLine(page)).includes("Done"));
  }
  await ctx.close();
}
{
  const { ctx, page } = await actor(E.wallet);
  await page.goto(`${BASE}/address/${E.wallet.toLowerCase()}`);
  await page.waitForTimeout(500);
  await ctx.close();
}
await browser.close();
const fails = results.filter((r) => r[0] === "FAIL").length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exit(fails ? 1 : 0);
