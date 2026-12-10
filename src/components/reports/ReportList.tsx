import Link from "next/link";
import { explorerAddress, shortAddress } from "@/config/brand";
import type { Report } from "@/lib/server/reports";

/** How each status is named on the site. A rejected report is never shown as the spender being cleared. */
export const STATUS_WORDS: Record<string, { text: string; tone: "amber" | "risk" | "plain" }> = {
  Open: { text: "Reported, not resolved", tone: "amber" },
  Upheld: { text: "Upheld by reviewers (run by the team)", tone: "risk" },
  Rejected: { text: "Rejected by reviewers (this report only)", tone: "plain" },
  Expired: { text: "Expired without a decision", tone: "plain" },
};

export function StatusChip({ status }: { status: string }) {
  const s = STATUS_WORDS[status] ?? { text: status, tone: "plain" as const };
  return (
    <span className="qs-chip" data-tone={s.tone === "plain" ? undefined : s.tone}>
      {s.text}
    </span>
  );
}

export function ReportList({ reports, showSpender = true }: { reports: Report[]; showSpender?: boolean }) {
  return (
    <div className="grid gap-2">
      {reports.map((r) => (
        <Link key={r.id} href={`/report/${r.id}`} className="qs-card grid gap-2 p-4 md:grid-cols-[auto_1fr_auto] md:items-center" data-testid="report-item">
          <span className="qs-mono text-[14px] text-lime">#{r.id}</span>
          <span className="min-w-0 text-[14px]">
            {showSpender ? <span className="qs-mono">{shortAddress(r.spender)} </span> : null}
            <span className="text-muted [overflow-wrap:anywhere]">{r.note ? `“${r.note.slice(0, 140)}”` : "(no note)"}</span>
          </span>
          <StatusChip status={r.status} />
        </Link>
      ))}
    </div>
  );
}

export const addrLink = (a: string) => (
  <a href={explorerAddress(a)} target="_blank" rel="noreferrer" className="qs-mono hover:text-lime [overflow-wrap:anywhere]">
    {a}
  </a>
);
