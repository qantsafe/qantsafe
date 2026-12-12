#!/usr/bin/env node
// Applies the owner's brand files (the originals are only read, never changed):
//   node scripts/apply-owner-assets.mjs <mark.png> [<square.jpg>] [<banner.jpg>]
// <mark.png> is the transparent mark (any aspect ratio; trimmed and padded to a square, never stretched). It is a single colour
// (#cbff00, the site's lime), so the site draws it as a CSS mask. Writes:
//   public/brand/mark.webp              white on transparent, square, used as the CSS mask in src/components/site/Mark.tsx
//   public/brand/qantsafe-mark.webp     trimmed mark in its own colour (aspect kept)
//   public/brand/qantsafe-mark-square.webp  the same padded to a square (token page, wallet/token chips)
//   public/brand/qantsafe-logo.webp     the owner's square logo on black, 1024 px (from <square.jpg>)
//   public/brand/qantsafe-banner.webp   the owner's 3:1 banner, 1500x500 (from <banner.jpg>)
//   src/app/icon.png, src/app/apple-icon.png, src/app/favicon.ico (16/32/48), the mark on the site's dark tile
//   src/app/opengraph-image.jpg         the share image: the owner's banner art (mark + wordmark) with the slogan drawn below
// and prints MARK_V (src/components/site/Mark.tsx) and OG_V (src/lib/seo.ts) for cache busting.
import sharp from "sharp";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [markSrc, squareSrc, bannerSrc] = process.argv.slice(2);
if (!markSrc) {
  console.log("usage: apply-owner-assets.mjs <mark.png> [<square.jpg>] [<banner.jpg>]");
  process.exit(2);
}
const p = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url));
const NIGHT = "#050605";
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const hash = (b) => createHash("sha256").update(b).digest("hex").slice(0, 8);
mkdirSync(p("public/brand"), { recursive: true });

// Trim the transparent margin, then pad (not stretch) to a square.
const trimmed = await sharp(readFileSync(markSrc)).ensureAlpha().trim().png().toBuffer();
const tm = await sharp(trimmed).metadata();
const side = Math.max(tm.width, tm.height);
const square = await sharp(trimmed)
  .extend({
    top: Math.floor((side - tm.height) / 2),
    bottom: Math.ceil((side - tm.height) / 2),
    left: Math.floor((side - tm.width) / 2),
    right: Math.ceil((side - tm.width) / 2),
    background: CLEAR,
  })
  .png()
  .toBuffer();

writeFileSync(p("public/brand/qantsafe-mark.webp"), await sharp(trimmed).resize({ width: 512, height: 512, fit: "inside" }).webp({ quality: 92, alphaQuality: 100 }).toBuffer());
writeFileSync(p("public/brand/qantsafe-mark-square.webp"), await sharp(square).resize(512, 512).webp({ quality: 92, alphaQuality: 100 }).toBuffer());

// CSS mask: keep alpha, paint white.
const sq512 = await sharp(square).resize(512, 512).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
for (let i = 0; i < sq512.data.length; i += 4) sq512.data[i] = sq512.data[i + 1] = sq512.data[i + 2] = 255;
const maskBuf = await sharp(sq512.data, { raw: sq512.info }).webp({ quality: 95, alphaQuality: 100 }).toBuffer();
writeFileSync(p("public/brand/mark.webp"), maskBuf);

if (squareSrc) writeFileSync(p("public/brand/qantsafe-logo.webp"), await sharp(readFileSync(squareSrc)).resize(1024, 1024).webp({ quality: 88 }).toBuffer());
if (bannerSrc) writeFileSync(p("public/brand/qantsafe-banner.webp"), await sharp(readFileSync(bannerSrc)).resize(1500, 500).webp({ quality: 86 }).toBuffer());

// App icons: the mark on the site's dark tile, about 72 % of the tile.
const tile = async (size) =>
  sharp({ create: { width: size, height: size, channels: 4, background: NIGHT } })
    .composite([{ input: await sharp(square).resize(Math.round(size * 0.72), Math.round(size * 0.72)).png().toBuffer(), gravity: "center" }])
    .png()
    .toBuffer();
writeFileSync(p("src/app/icon.png"), await tile(192));
writeFileSync(p("src/app/apple-icon.png"), await tile(180));

// favicon.ico: 16, 32 and 48 px RGBA PNG entries in one ICO container.
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map(async (s) => sharp(await tile(s)).ensureAlpha().png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(s, o);
  head.writeUInt8(s, o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pngs[i].length, o + 8);
  head.writeUInt32LE(offset, o + 12);
  offset += pngs[i].length;
});
writeFileSync(p("src/app/favicon.ico"), Buffer.concat([head, ...pngs]));

// Share image 1200x630: the centre of the owner's banner (mark + wordmark) on top, the slogan drawn below.
let ogBuf = null;
if (bannerSrc) {
  const art = await sharp(readFileSync(bannerSrc)).resize(1200, 400).extract({ left: 0, top: 30, width: 1200, height: 330 }).png().toBuffer();
  const text = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300">
  <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ccff00"/></linearGradient></defs>
  <text x="600" y="62" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="44" font-weight="650" fill="url(#t)">The token approvals you gave on Robinhood Chain,</text>
  <text x="600" y="120" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="44" font-weight="650" fill="url(#t)">with a risk score you can read.</text>
  <text x="600" y="200" text-anchor="middle" font-family="Menlo, monospace" font-size="24" fill="#f2f4ef" fill-opacity=".6">ERC-20 + Permit2 · read live · revoke from your wallet</text>
</svg>`;
  ogBuf = await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#000000" } })
    .composite([
      { input: art, top: 0, left: 0 },
      // Fade the banner's background shapes into black so its bottom edge leaves no seam.
      { input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="140"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="1200" height="140" fill="url(#f)"/></svg>`), top: 190, left: 0 },
      { input: Buffer.from(text), top: 330, left: 0 },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();
  writeFileSync(p("src/app/opengraph-image.jpg"), ogBuf);
}

console.log(`MARK_V = "${hash(maskBuf)}"`);
if (ogBuf) console.log(`OG_V = "${hash(ogBuf)}"`);
