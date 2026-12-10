import { NextResponse } from "next/server";
import { isAddress } from "@/config/brand";
import { allowPublic, tooMany } from "@/lib/guard";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { quickPass } from "@/lib/server/rows";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The quick pass for an owner: every listed token × every listed spender (ERC-20 and Permit2) read live through Multicall3,
 * plus the listed tokens the owner holds. Cached for 30 s per owner.
 */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "quick", 20, 400))) return tooMany();
  const owner = new URL(request.url).searchParams.get("owner") ?? "";
  if (!isAddress(owner)) return NextResponse.json({ error: "Not an address." }, { status: 400 });
  const key = `quick:${owner.toLowerCase()}`;
  try {
    const hit = await cacheGet(key);
    if (hit) return new NextResponse(hit, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    const out = JSON.stringify(await quickPass(owner.toLowerCase()));
    await cacheSet(key, out, 30);
    return new NextResponse(out, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The chain could not be reached." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
