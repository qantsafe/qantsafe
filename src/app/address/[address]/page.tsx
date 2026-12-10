import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AddressCheck } from "@/components/check/AddressCheck";
import { isAddress, shortAddress } from "@/config/brand";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }): Promise<Metadata> {
  const { address } = await params;
  return pageMeta({ path: `/address/${address}`, title: `Approvals of ${shortAddress(address)} | QantSafe`, description: `Token approvals given by ${address} on Robinhood Chain, each read live with an open risk score.`, noindex: true });
}

export default async function AddressPage({ params, searchParams }: { params: Promise<{ address: string }>; searchParams: Promise<{ from?: string }> }) {
  const { address } = await params;
  const { from } = await searchParams;
  if (!isAddress(address)) notFound();
  return (
    <div className="qs-wrap grid gap-6 pb-10 pt-10">
      <div className="grid gap-2">
        <p className="qs-eyebrow">Approval check</p>
        <h1 className="qs-h2">Token approvals of {shortAddress(address)}</h1>
        {from === "recent" ? (
          <p className="qs-note max-w-[80ch]" data-testid="example-source">
            Picked from the chain: a wallet that set a token approval in the newest blocks. It is a random recent approver, not a judgement about it. Paste your own address any time.
          </p>
        ) : from === "team" ? (
          <p className="qs-note max-w-[80ch]">This is the QantSafe team&apos;s own wallet.</p>
        ) : null}
        <p className="text-[14px] text-muted">
          Every number below is read from Robinhood Chain when you open this page. <Link href="/docs" className="qs-link">How the check works</Link>
        </p>
      </div>
      <AddressCheck owner={address.toLowerCase()} />
    </div>
  );
}
