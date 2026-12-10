import Link from "next/link";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { Wordmark } from "@/components/site/Mark";
import { CaPill } from "@/components/site/CaPill";

const COLS = [
  { title: "Product", links: [["/check", "Check an address"], ["/reports", "Spender reports"], ["/evidence", "Evidence"], ["/roadmap", "Roadmap"]] },
  { title: "Learn", links: [["/docs", "How it works"], ["/docs#score", "Risk score formula"], ["/docs#coverage", "Coverage and limits"], ["/token", `${BRAND.symbol} token`]] },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-coal">
      <div className="qs-wrap grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="grid content-start gap-4">
          <Wordmark />
          <p className="qs-body max-w-[46ch]">
            Lists the token approvals any address gave on {CHAIN.name}, reads each one live with an open risk score, and lets the owner revoke from their own
            wallet. A low score does not mean an approval cannot be misused.
          </p>
          <div className="max-w-[420px]">
            <CaPill testid="ca-pill-footer" />
          </div>
        </div>
        {COLS.map((c) => (
          <div key={c.title} className="grid content-start gap-3">
            <p className="qs-label">{c.title}</p>
            {c.links.map(([href, label]) => (
              <Link key={href} href={href} className="text-[15px] text-muted transition-colors hover:text-ink">
                {label}
              </Link>
            ))}
            {c.title === "Learn" ? (
              <>
                {BRAND.hasX ? (
                  <a href={BRAND.x} target="_blank" rel="noreferrer" className="text-[15px] text-muted hover:text-ink">
                    X {BRAND.xHandle}
                  </a>
                ) : null}
                {hasGithub ? (
                  <a href={BRAND.github} target="_blank" rel="noreferrer" className="text-[15px] text-muted hover:text-ink">
                    Source on GitHub
                  </a>
                ) : null}
              </>
            ) : null}
          </div>
        ))}
      </div>
      <div className="qs-wrap flex flex-wrap items-center justify-between gap-3 border-t border-line py-6 text-[13px] text-faint">
        <span>
          {BRAND.name} on {CHAIN.name} (chain id {CHAIN.id}). Reads are public chain data; this site never holds keys or funds.
        </span>
        <Link href="/llms.txt" className="hover:text-ink">
          llms.txt
        </Link>
      </div>
    </footer>
  );
}
