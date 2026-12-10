import { NextResponse } from "next/server";
import { allowPublic, tooMany } from "@/lib/guard";
import { getReport } from "@/lib/server/reports";
import { getStore } from "@/lib/server/store";
import { ok, fail } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await allowPublic(getStore(), request, "report", 40, 800))) return tooMany();
  const { id } = await ctx.params;
  const n = Number(id);
  if (!/^\d{1,9}$/.test(id) || n < 0) return NextResponse.json({ error: "Bad report number." }, { status: 400 });
  try {
    const r = await getReport(n);
    if (!r) return NextResponse.json({ error: "No such report." }, { status: 404 });
    return ok(r, 10);
  } catch (e) {
    return fail(e);
  }
}
