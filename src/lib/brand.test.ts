import { test } from "node:test";
import assert from "node:assert/strict";
import { BRAND, hasGithub } from "../config/brand";

test("X handle and public repository are set and well formed", () => {
  assert.equal(BRAND.hasX, true);
  assert.equal(BRAND.x, "https://x.com/qantsafexyz");
  assert.equal(BRAND.xHandle, "@qantsafexyz");
  assert.equal(hasGithub, true);
  assert.equal(BRAND.github, "https://github.com/qantsafe/qantsafe");
});
