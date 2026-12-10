import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { explorerAddress, isAddress, shortAddress } from "@/config/brand";
import { CONTRACTS, PARAMS, reportsLive } from "@/config/contracts";
import { spenderFacts } from "@/lib/server/live";
import { reportsFor } from "@/lib/server/reports";
import { ReportList } from "@/components/reports/ReportList";
import { FileReport } from "@/components/reports/ReportActions";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }): Promise<Metadata> {
  const { address } = await params;
  return pageMeta({ path: `/spender/${address}`, title: `Spender ${shortAddress(address)} | QantSafe`, description: `What Robinhood Chain says about spender ${address}: contract code, published source${reportsLive() ? ", and reports filed on QsafeReports" : ""}.`, noindex: true });
}

export default async function SpenderPage({ params }: { params: Promise<{ address: string }> }) {
  const { address: raw } = await params;
  if (!isAddress(raw)) notFound();
  const address = raw.toLowerCase();
  let facts = null;
  let error: string | null = null;
  try {
    facts = (await spenderFacts([address])).get(address) ?? null;
  } catch {
    error = "The chain could not be reached. Reload in a moment.";
  }
  const reports = await reportsFor(address).catch(() => []);
  return (
    <div className="qs-wrap grid gap-6 pb-10 pt-10">
      <div className="grid gap-2">
        <p className="qs-eyebrow">Spender</p>
        <h1 className="qs-h2">{facts?.label ?? shortAddress(address)}</h1>
        <a href={explorerAddress(address)} target="_blank" rel="noreferrer" className="qs-mono text-[14px] text-muted hover:text-lime [overflow-wrap:anywhere]">
          {address}
        </a>
      </div>
      {error ? <p className="qs-alert">{error}</p> : null}
      {facts ? (
        <div className="grid gap-3 md:grid-cols-3" data-testid="spender-facts">
          <Fact label="Code at this address" value={facts.isContract ? `Contract, ${facts.codeSize.toLocaleString("en-US")} bytes` : "None: a wallet (or a delegated wallet)"} />
          <Fact
            label="Published source"
            value={!facts.isContract ? "Not applicable" : facts.sourcePublished === true ? "Verified source found" : facts.sourcePublished === false ? "No verified source found" : "Could not be checked"}
            note={facts.isContract ? `Checked: ${facts.sourceChecked}` : undefined}
          />
          <Fact
            label="Name"
            value={facts.label ? `${facts.label} (on QantSafe's spender list)` : facts.declaredName ? `${facts.declaredName} (self-declared by its deployer)` : "No name"}
            note={
              facts.nameClash
                ? facts.clashKind === "known-fork"
                  ? `Common contract name; not the listed ${facts.nameClash} address. This address is on the curated list of known forks.`
                  : `Uses the name ${facts.nameClash}, which belongs to a different address on the list.`
                : undefined
            }
            warn={facts.clashKind !== "known-fork"}
          />
        </div>
      ) : null}
      <section className="qs-panel grid gap-4 p-5 sm:p-7">
        <h2 className="qs-h3">Reports on QsafeReports</h2>
        {!reportsLive() ? (
          <p className="qs-note" data-testid="reports-not-deployed">
            QsafeReports is not deployed yet, so no report can be filed or read. Its rules are on the <Link href="/reports" className="qs-link">Reports page</Link>.
          </p>
        ) : (
          <>
            {facts?.reports ? (
              <p className="text-[14px] text-muted" data-testid="spender-summary">
                From the contract: {facts.reports.total} report{facts.reports.total === 1 ? "" : "s"}, {facts.reports.open} open, {facts.reports.upheld} upheld, {facts.reports.rejected} rejected, {facts.reports.expired} expired. A rejected report closes that report only; it does not clear the spender.
              </p>
            ) : null}
            {reports.length ? <ReportList reports={reports} showSpender={false} /> : <p className="text-muted">No report filed about this spender.</p>}
            <div className="border-t border-line pt-4">
              <h3 className="mb-3 font-medium">File a report</h3>
              <FileReport contract={CONTRACTS.reports} spender={address} bond={PARAMS.bondWei.toString()} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Fact({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className="qs-card p-4">
      <p className="qs-label">{label}</p>
      <p className="mt-1 text-[15px]">{value}</p>
      {note ? <p className={`mt-1 text-[12.5px] ${warn ? "text-risk" : "text-faint"}`}>{note}</p> : null}
    </div>
  );
}
