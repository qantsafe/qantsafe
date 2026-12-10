import { NextResponse } from "next/server";
import { allowPublic, tooMany } from "@/lib/guard";
import { pickExample } from "@/lib/server/example";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/** A real address with live approvals for the one-click check (see src/lib/server/example.ts). */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "example", 20, 300))) return tooMany();
  try {
    return NextResponse.json(await pickExample(), { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No example could be read from the newest blocks right now. Paste any address instead." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
