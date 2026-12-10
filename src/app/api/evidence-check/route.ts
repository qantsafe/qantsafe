import { NextResponse } from "next/server";
import { isAddress } from "@/config/brand";
import { allowPublic, tooMany } from "@/lib/guard";
import { checkEvidence } from "@/lib/server/reports";
import { getStore } from "@/lib/server/store";
import { fail } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

/** Server check of an evidence transaction before a report is offered (see checkEvidence). Shown, never enforced on chain. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "evidence", 20, 400))) return tooMany();
  const u = new URL(request.url);
  const tx = u.searchParams.get("tx") ?? "";
  const spender = u.searchParams.get("spender") ?? "";
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx) || !isAddress(spender)) return NextResponse.json({ error: "tx must be a 32-byte hash and spender an address." }, { status: 400 });
  try {
    return NextResponse.json(await checkEvidence(tx, spender), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return fail(e);
  }
}
