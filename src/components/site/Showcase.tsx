import { RISK_RULES } from "@/lib/risk";
import { reportsLive } from "@/config/contracts";

/*
 * The hero showcase: a wide rounded panel with drifting arcs and three floating cards that show how a result row reads. The
 * cards print the real scoring rules and labels; they carry no wallet, amount or price.
 */
export function Showcase() {
  const pick = (id: string) => RISK_RULES.find((r) => r.id === id)!;
  const rows = [pick("unlimited"), pick("value-1000"), pick("age-90"), pick("wallet")];
  const score = rows.reduce((n, r) => n + r.points, 0);
  return (
    <div className="qs-showcase relative mx-auto mt-14 w-full p-4 sm:p-8" data-reveal data-testid="showcase">
      <svg className="qs-arcs" viewBox="0 0 800 800" aria-hidden="true">
        {[180, 260, 340].map((r, i) => (
          <circle key={r} cx="400" cy="400" r={r} fill="none" stroke="#ccff00" strokeOpacity={0.12 - i * 0.03} strokeWidth="1.2" strokeDasharray={`${40 + i * 30} ${18 + i * 12}`} />
        ))}
      </svg>
      <p className="relative mb-4 text-center text-[12.5px] text-faint">How a result reads (the rules below are the real formula; no wallet is shown)</p>
      <div className="relative grid gap-4 md:grid-cols-[1.25fr_1fr]">
        <div className="qs-float rounded-2xl border border-line2 bg-panel/90 p-5 backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <p className="qs-label">One approval, scored</p>
            <span className="qs-score qs-pulse" data-band="high">
              {score}
            </span>
          </div>
          <ul className="mt-4 grid gap-2">
            {rows.map((r) => (
              <li key={r.id} className="flex items-baseline gap-3 text-[14px]">
                <span className="qs-mono w-9 shrink-0 text-lime">+{r.points}</span>
                <span>{r.label}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12.5px] text-faint">Bands: low under 25, medium 25 to 49, high 50 and up.</p>
        </div>
        <div className="grid gap-4">
          <div className="qs-float b relative overflow-hidden rounded-2xl border border-line2 bg-panel/90 p-5 backdrop-blur">
            <span className="qs-wipe" aria-hidden="true" />
            <p className="qs-label">Revoke</p>
            <p className="mt-2 text-[15px]">approve(spender, 0) per ERC-20 pair, one Permit2 lockdown for every Permit2 pair.</p>
            <p className="mt-2 text-[13px] text-muted">Batched when the wallet supports EIP-5792, otherwise one confirmation each.</p>
          </div>
          <div className="qs-float c rounded-2xl border border-line2 bg-panel/90 p-5 backdrop-blur">
            <p className="qs-label">Reports</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="qs-chip" data-tone="amber">Reported, not resolved</span>
              <span className="qs-chip" data-tone="risk">Upheld by reviewers (run by the team)</span>
            </div>
            <p className="mt-2 text-[13px] text-muted" data-testid="showcase-reports">
              {reportsLive() ? "Bonded on QsafeReports; a dispute costs the same bond." : "How a report will read: QsafeReports is not deployed yet, so no report exists."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
