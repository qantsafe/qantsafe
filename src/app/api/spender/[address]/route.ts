import { NextResponse } from "next/server";
import { isAddress } from "@/config/brand";
import { allowPublic, tooMany } from "@/lib/guard";
import { spenderFacts } from "@/lib/server/live";
import { reportsFor } from "@/lib/server/reports";
import { getStore } from "@/lib/server/store";
import { ok, fail } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

/** Facts about one spender (code, published source, curated label) and every report filed about it on QsafeReports. */
export async function GET(request: Request, ctx: { params: Promise<{ address: string }> }) {
  if (!(await allowPublic(getStore(), request, "spender", 30, 600))) return tooMany();
  const { address } = await ctx.params;
  if (!isAddress(address)) return NextResponse.json({ error: "Not an address." }, { status: 400 });
  try {
    const facts = (await spenderFacts([address])).get(address.toLowerCase());
    const reports = await reportsFor(address.toLowerCase());
    return ok({ facts, reports }, 20);
  } catch (e) {
    return fail(e);
  }
}
