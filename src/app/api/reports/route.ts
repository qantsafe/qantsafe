import { allowPublic, tooMany } from "@/lib/guard";
import { contractState, listReports } from "@/lib/server/reports";
import { getStore } from "@/lib/server/store";
import { ok, fail } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

/** The newest reports (up to 100) and the contract's parameters, reviewers and totals. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "reports", 30, 600))) return tooMany();
  try {
    const [state, reports] = await Promise.all([contractState(), listReports(100)]);
    return ok({ state, reports }, 15);
  } catch (e) {
    return fail(e);
  }
}
