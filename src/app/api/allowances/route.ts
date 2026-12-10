import { NextResponse } from "next/server";
import { isAddress } from "@/config/brand";
import { allowPublic, readBody, tooLarge, tooMany } from "@/lib/guard";
import { buildRows, type PairIn } from "@/lib/server/rows";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Body = { owner?: string; pairs?: PairIn[] };

const okPair = (p: PairIn) =>
  p && (p.kind === "erc20" || p.kind === "permit2") && isAddress(p.token) && isAddress(p.spender) && (p.block === undefined || Number.isInteger(p.block)) && (p.tx === undefined || /^0x[0-9a-fA-F]{64}$/.test(p.tx)) && (p.setAmount === undefined || /^\d{1,80}$/.test(p.setAmount)) && (p.ageUnconfirmed === undefined || typeof p.ageUnconfirmed === "boolean");

/** Live rows for the given pairs: allowance, balance, value, spender facts and the risk score, all read at the latest block. */
export async function POST(request: Request) {
  if (!(await allowPublic(getStore(), request, "rows", 30, 600))) return tooMany();
  const body = await readBody<Body>(request, 200_000);
  if (!body.ok) return body.tooLarge ? tooLarge() : NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  const { owner = "", pairs = [] } = body.value;
  if (!isAddress(owner)) return NextResponse.json({ error: "Not an address." }, { status: 400 });
  if (!Array.isArray(pairs) || pairs.length > 600 || !pairs.every(okPair)) return NextResponse.json({ error: "pairs: up to 600 valid pairs." }, { status: 400 });
  try {
    const clean = pairs.map((p) => ({ kind: p.kind, token: p.token.toLowerCase(), spender: p.spender.toLowerCase(), block: p.block, tx: p.tx, setAmount: p.setAmount, ageUnconfirmed: p.ageUnconfirmed === true }));
    const out = await buildRows(owner.toLowerCase(), clean);
    return new NextResponse(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The chain could not be reached." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
