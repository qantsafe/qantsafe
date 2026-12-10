import { NextResponse } from "next/server";
import { isAddress } from "@/config/brand";
import { allowPublic, readBody, tooLarge, tooMany } from "@/lib/guard";
import { chainHead, liveDeps, planJobs, runStep, type Mode } from "@/lib/server/scan";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Body = { mode?: Mode; subject?: string; tokens?: string[]; head?: number; cursor?: number };

/**
 * One step of a log scan (see src/lib/server/scan.ts). The browser calls it again with `next` and the `head` from the first
 * answer until `done`. Reads only; rate limited per network.
 */
export async function POST(request: Request) {
  if (!(await allowPublic(getStore(), request, "scan", 90, 1200))) return tooMany();
  const body = await readBody<Body>(request, 8_000);
  if (!body.ok) return body.tooLarge ? tooLarge() : NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  const { mode = "owner", subject = "", tokens = [], cursor = 0 } = body.value;
  if (mode !== "owner" && mode !== "spender") return NextResponse.json({ error: "Unknown mode." }, { status: 400 });
  if (!isAddress(subject)) return NextResponse.json({ error: "Not an address." }, { status: 400 });
  if (!Array.isArray(tokens) || tokens.length > 80 || !tokens.every((t) => typeof t === "string" && isAddress(t))) return NextResponse.json({ error: "tokens: up to 80 addresses." }, { status: 400 });
  if (!Number.isInteger(cursor) || cursor < 0) return NextResponse.json({ error: "Bad cursor." }, { status: 400 });
  try {
    const now = await chainHead();
    const head = Number.isInteger(body.value.head) && body.value.head! > 0 && body.value.head! <= now ? body.value.head! : now;
    const jobs = planJobs(mode, subject.toLowerCase(), tokens, head);
    const step = await runStep(mode, subject.toLowerCase(), jobs, Math.min(cursor, jobs.length), head, liveDeps(head), { budgetMs: 9_000, maxJobs: mode === "owner" ? 30 : 16 });
    return NextResponse.json(step, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The chain could not be reached." }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
