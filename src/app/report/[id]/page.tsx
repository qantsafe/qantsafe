import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { explorerTx, shortAddress } from "@/config/brand";
import { CONTRACTS, PARAMS, reportsLive, reviewerPowers } from "@/config/contracts";
import { checkEvidence, getReport } from "@/lib/server/reports";
import { StatusChip, addrLink } from "@/components/reports/ReportList";
import { ReportControls } from "@/components/reports/ReportActions";
import { pageMeta } from "@/lib/seo";
import { unixNow } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return pageMeta({ path: `/report/${id}`, title: `Report #${id} | QantSafe`, description: `Report #${id} on QsafeReports: the spender, the evidence transaction, the dispute and the reviewer votes, read from Robinhood Chain.`, noindex: true });
}

const utc = (t: number) => (t ? `${new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16)} UTC` : "—");

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!reportsLive() || !/^\d{1,9}$/.test(id)) notFound();
  const r = await getReport(Number(id)).catch(() => null);
  if (!r) notFound();
  const ev = await checkEvidence(r.evidenceTx, r.spender).catch(() => null);
  const now = unixNow();
  return (
    <div className="qs-wrap grid gap-6 pb-10 pt-10">
      <div className="grid gap-3">
        <p className="qs-eyebrow">Report #{r.id}</p>
        <h1 className="qs-h2">
          About <Link href={`/spender/${r.spender}`} className="hover:text-lime">{shortAddress(r.spender)}</Link>
        </h1>
        <StatusChip status={r.status} />
        {r.status === "Rejected" ? <p className="text-[14px] text-muted">Rejected means reviewers did not uphold this report. It says nothing about other reports or about the spender in general.</p> : null}
      </div>
      <div className="qs-panel grid gap-3 p-5 text-[14.5px] sm:p-7">
        <Line k="Spender">{addrLink(r.spender)}</Line>
        <Line k="Reporter">{addrLink(r.reporter)}</Line>
        <Line k="Filed">{utc(r.filedAt)}{r.reportTx ? <> · <a className="qs-link" href={explorerTx(r.reportTx)} target="_blank" rel="noreferrer">filing transaction</a></> : null}</Line>
        <Line k="Evidence">
          <a className="qs-link qs-mono [overflow-wrap:anywhere]" href={explorerTx(r.evidenceTx)} target="_blank" rel="noreferrer">{r.evidenceTx}</a>
          {ev ? <span className="block text-muted">Site check: {ev.found ? `${ev.status}, ${ev.transfers} token transfers, ${ev.relation.length ? ev.relation.join(", ") : "the spender takes no part in it"}` : "transaction not found"}.</span> : null}
        </Line>
        <Line k="Note">{r.note ?? "—"}</Line>
        <Line k="Dispute">{r.disputer ? <>{addrLink(r.disputer)} at {utc(r.disputedAt)}: {r.disputeNote ?? "—"}</> : `None yet (window closes ${utc(r.filedAt + PARAMS.reviewWaitHours * 3600)})`}</Line>
        <Line k="Votes">{r.upholdVotes} uphold, {r.rejectVotes} reject (quorum {r.quorum}: a majority of the {r.activeAtFiling} reviewers active when it was filed, at least 2)</Line>
        {r.closedAt ? <Line k="Closed">{utc(r.closedAt)}</Line> : null}
      </div>
      <ul className="grid list-disc gap-1 pl-5 text-[13.5px] text-faint" data-testid="reviewer-powers">
        {reviewerPowers().map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="text-[13.5px] text-faint"><Link href="/reports#reviewers" className="qs-link">What reviewers can and cannot do</Link></p>
      <ReportControls contract={CONTRACTS.reports} report={{ id: r.id, reporter: r.reporter, disputer: r.disputer, status: r.status, filedAt: r.filedAt }} bond={PARAMS.bondWei.toString()} now={now} />
    </div>
  );
}

function Line({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 md:grid-cols-[140px_1fr]">
      <span className="qs-label pt-0.5">{k}</span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}
