import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLatest, pairKey, parseErc20, parsePermit2, type RawLog } from "./approvals";
import { TOPIC_APPROVAL, TOPIC_P2_APPROVAL, TOPIC_P2_LOCKDOWN, TOPIC_P2_PERMIT } from "@/config/chainfacts";

const owner = "0x9b86f2a57c693d7c3013992cb4d858f4c3dd32f0";
const spender = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const token = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const t = (a: string) => `0x${a.slice(2).padStart(64, "0")}`;
const P2 = { approval: TOPIC_P2_APPROVAL, permit: TOPIC_P2_PERMIT, lockdown: TOPIC_P2_LOCKDOWN };
const log = (over: Partial<RawLog>): RawLog => ({ address: token, topics: [TOPIC_APPROVAL, t(owner), t(spender)], data: `0x${(5n).toString(16).padStart(64, "0")}`, blockNumber: "0x10", logIndex: "0x1", transactionHash: "0xabc", ...over });

test("ERC-20 approval parses; ERC-721 and other owners do not", () => {
  const s = parseErc20(log({}), owner)!;
  assert.equal(s.token, token);
  assert.equal(s.spender, spender);
  assert.equal(s.setAmount, "5");
  assert.equal(s.block, 16);
  assert.equal(parseErc20(log({ topics: [TOPIC_APPROVAL, t(owner), t(spender), t("0x01")] }), owner), null);
  assert.equal(parseErc20(log({}), "0x0000000000000000000000000000000000000001"), null);
});

test("latest log wins per pair, by block then log index", () => {
  const m = new Map();
  mergeLatest(m, [parseErc20(log({ blockNumber: "0x20", data: `0x${"0".repeat(63)}9` }), owner), parseErc20(log({ blockNumber: "0x10" }), owner)]);
  mergeLatest(m, [parseErc20(log({ blockNumber: "0x20", logIndex: "0x0", data: `0x${"0".repeat(63)}7` }), owner)]);
  assert.equal(m.size, 1);
  assert.equal(m.get(pairKey("erc20", token, spender)).setAmount, "9");
});

test("Permit2 approval, permit and lockdown parse", () => {
  const p2token = "0x0bd7d308f8e1639fab988df18a8011f41eacad73";
  const router = "0x00000000000000000000000000000000000000aa";
  const data = `0x${(123n).toString(16).padStart(64, "0")}${(1_800_000_000n).toString(16).padStart(64, "0")}`;
  const a = parsePermit2({ ...log({}), address: spender, topics: [TOPIC_P2_APPROVAL, t(owner), t(p2token), t(router)], data }, owner, P2)!;
  assert.equal(a.kind, "permit2");
  assert.equal(a.token, p2token);
  assert.equal(a.spender, router);
  assert.equal(a.setAmount, "123");
  assert.equal(a.expiration, 1_800_000_000);
  const p = parsePermit2({ ...log({}), address: spender, topics: [TOPIC_P2_PERMIT, t(owner), t(p2token), t(router)], data: data + "0".repeat(64) }, owner, P2)!;
  assert.equal(p.setAmount, "123");
  const l = parsePermit2({ ...log({}), address: spender, topics: [TOPIC_P2_LOCKDOWN, t(owner)], data: `${t(p2token)}${t(router).slice(2)}` }, owner, P2)!;
  assert.equal(l.token, p2token);
  assert.equal(l.spender, router);
  assert.equal(l.setAmount, "0");
});
