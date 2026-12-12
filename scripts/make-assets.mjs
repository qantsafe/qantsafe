#!/usr/bin/env node
// Placeholder brand art drawn here (no third-party art): the mark (white on transparent, used as a CSS mask), the favicon
// set and the share image. Replaced by the owner's files through scripts/apply-owner-assets.mjs (done 12 Dec 2026: do not run
// this script again, it would overwrite the owner's mark).
//   node scripts/make-assets.mjs
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const p = (x) => fileURLToPath(new URL(x, root));
mkdirSync(p("public/brand"), { recursive: true });

// The mark: a ring with a gap (an approval left open) and a short bar across the gap (revoked).
const mark = (fg, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  ${bg ? `<rect width="256" height="256" rx="56" fill="${bg}"/>` : ""}
  <path d="M128 40a88 88 0 1 0 62.2 150.2" fill="none" stroke="${fg}" stroke-width="30" stroke-linecap="round"/>
  <path d="M158 158l50 50" stroke="${fg}" stroke-width="30" stroke-linecap="round"/>
  <circle cx="128" cy="128" r="26" fill="${fg}"/>
</svg>`;

await sharp(Buffer.from(mark("#ffffff"))).resize(256, 256).webp({ quality: 95 }).toFile(p("public/brand/mark.webp"));
const tile = Buffer.from(mark("#050605", "#ccff00"));
await sharp(tile).resize(192, 192).png().toFile(p("src/app/icon.png"));
await sharp(tile).resize(180, 180).png().toFile(p("src/app/apple-icon.png"));

// favicon.ico: one 48x48 RGBA PNG inside an ICO container.
const png48 = await sharp(tile).resize(48, 48).ensureAlpha().png().toBuffer();
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(1, 4);
head.writeUInt8(48, 6);
head.writeUInt8(48, 7);
head.writeUInt8(0, 8);
head.writeUInt8(0, 9);
head.writeUInt16LE(1, 10);
head.writeUInt16LE(32, 12);
head.writeUInt32LE(png48.length, 14);
head.writeUInt32LE(22, 18);
writeFileSync(p("src/app/favicon.ico"), Buffer.concat([head, png48]));

// Share image 1200x630: wordmark, slogan, and the score rules as drawn text (no wallet, no numbers about anyone).
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs>
    <radialGradient id="g" cx="15%" cy="0%" r="120%"><stop offset="0" stop-color="#1d2600"/><stop offset=".45" stop-color="#0b0e00"/><stop offset="1" stop-color="#050605"/></radialGradient>
    <linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ccff00"/></linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  ${[220, 300, 380].map((r, i) => `<circle cx="1010" cy="315" r="${r}" fill="none" stroke="#ccff00" stroke-opacity="${0.16 - i * 0.04}" stroke-width="2" stroke-dasharray="${50 + i * 30} ${20 + i * 12}"/>`).join("")}
  <g transform="translate(80 78) scale(.25)">${mark("#ccff00").replace(/<\/?svg[^>]*>/g, "")}</g>
  <text x="156" y="122" font-family="Inter, Helvetica, Arial, sans-serif" font-size="40" font-weight="650" fill="#f2f4ef">QantSafe</text>
  <text x="80" y="270" font-family="Inter, Helvetica, Arial, sans-serif" font-size="62" font-weight="650" fill="url(#t)">The token approvals you gave</text>
  <text x="80" y="345" font-family="Inter, Helvetica, Arial, sans-serif" font-size="62" font-weight="650" fill="url(#t)">on Robinhood Chain,</text>
  <text x="80" y="420" font-family="Inter, Helvetica, Arial, sans-serif" font-size="62" font-weight="650" fill="url(#t)">with a risk score you can read.</text>
  <text x="80" y="540" font-family="Menlo, monospace" font-size="24" fill="#f2f4ef" fill-opacity=".6">ERC-20 + Permit2 · read live · revoke from your wallet</text>
</svg>`;
await sharp(Buffer.from(og)).jpeg({ quality: 88 }).toFile(p("src/app/opengraph-image.jpg"));
console.log("assets written");
