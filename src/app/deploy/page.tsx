import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { createHash } from "node:crypto";
import bytecode from "@/lib/contracts/bytecode.json";
import { PARAMS, reportsLive, CONTRACTS } from "@/config/contracts";
import { DeployPanel } from "@/components/deploy/DeployPanel";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Deploy (owner, local only)", robots: { index: false, follow: false } };

// Owner tool, local only: on any public host this route is a 404.
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export default async function DeployPage() {
  const host = (await headers()).get("host") ?? "";
  if (!LOCAL_HOST.test(host)) notFound();
  const code = (bytecode as { QsafeReports: string }).QsafeReports;
  const sha = createHash("sha256").update(Buffer.from(code.slice(2), "hex")).digest("hex");
  return (
    <div className="qs-wrap grid max-w-[880px] gap-6 pb-10 pt-10">
      <h1 className="qs-h2">Deploy QsafeReports</h1>
      <p className="qs-note">
        Owner tool on localhost only. Creation code {(code.length - 2) / 2} bytes, sha256 <span className="qs-mono [overflow-wrap:anywhere]">{sha}</span> (the same file scripts/verify-deployment.mjs compares).
      </p>
      {reportsLive() ? <p className="qs-alert">Already configured: {CONTRACTS.reports}. Deploying again makes a second, separate contract.</p> : null}
      <DeployPanel bytecode={code} bond={PARAMS.bondWei.toString()} stake={PARAMS.stakeWei.toString()} quorum={PARAMS.quorum} />
    </div>
  );
}
