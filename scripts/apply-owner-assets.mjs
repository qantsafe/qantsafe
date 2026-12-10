#!/usr/bin/env node
// Applies the owner's logo (any format sharp reads: PNG, JPG, SVG, WEBP):
//   node scripts/apply-owner-assets.mjs <logo-file>
// Writes public/brand/mark.webp (trimmed, white on transparent, used as a CSS mask so it takes the text colour), the favicon set
// (logo on the site's dark tile) and prints the new MARK_V for src/components/site/Mark.tsx. The share image stays as drawn by
// scripts/make-assets.mjs unless the owner supplies one.
import sharp from "sharp";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
if (!src) {
  console.log("usage: apply-owner-assets.mjs <logo-file>");
  process.exit(2);
}
const p = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url));
const trimmed = await sharp(readFileSync(src)).ensureAlpha().trim().resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
// Mask: keep alpha, paint white.
const { data, info } = await sharp(trimmed).raw().toBuffer({ resolveWithObject: true });
for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 255;
const maskBuf = await sharp(data, { raw: info }).webp({ quality: 95 }).toBuffer();
writeFileSync(p("public/brand/mark.webp"), maskBuf);
const tile = async (size) =>
  sharp({ create: { width: size, height: size, channels: 4, background: "#050605" } })
    .composite([{ input: await sharp(trimmed).resize(Math.round(size * 0.78), Math.round(size * 0.78)).toBuffer(), gravity: "center" }])
    .png()
    .toBuffer();
writeFileSync(p("src/app/icon.png"), await tile(192));
writeFileSync(p("src/app/apple-icon.png"), await tile(180));
const png48 = await tile(48);
const head = Buffer.alloc(22);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(1, 4);
head.writeUInt8(48, 6);
head.writeUInt8(48, 7);
head.writeUInt16LE(1, 10);
head.writeUInt16LE(32, 12);
head.writeUInt32LE(png48.length, 14);
head.writeUInt32LE(22, 18);
writeFileSync(p("src/app/favicon.ico"), Buffer.concat([head, png48]));
console.log(`MARK_V = "${createHash("sha256").update(maskBuf).digest("hex").slice(0, 8)}"`);
