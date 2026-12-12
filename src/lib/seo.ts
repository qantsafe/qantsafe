import type { Metadata } from "next";
import { BRAND, CHAIN, hasGithub } from "@/config/brand";
import { reportsSentence } from "@/config/contracts";

/** Share image version: bump when src/app/opengraph-image.jpg changes. */
export const OG_V = "3adfd603";
export const OG_ALT = `${BRAND.name}: token approvals of any address on Robinhood Chain, each read live with an open risk score.`;

export const HOME_TITLE = `${BRAND.name} | Token approvals on Robinhood Chain, with a risk score you can read`;
export const HOME_DESCRIPTION = `Paste any Robinhood Chain address to list the ERC-20 and Permit2 approvals it gave. Each one is read live: amount, what the spender can reach at today's Chainlink price, when it was set, and an open risk score. Revoke from your own wallet. ${reportsSentence()}`;

export function pageMeta({ path, title, description, noindex = false }: { path: string; title: string; description: string; noindex?: boolean }): Metadata {
  const url = `${BRAND.url}${path === "/" ? "" : path}`;
  const images = [{ url: `/opengraph-image.jpg?v=${OG_V}`, width: 1200, height: 630, alt: OG_ALT }];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, siteName: BRAND.name, title, description, locale: "en_US", images },
    twitter: {
      card: "summary_large_image",
      ...(BRAND.hasX ? { site: BRAND.xHandle, creator: BRAND.xHandle } : {}),
      title,
      description,
      images: [{ url: `/opengraph-image.jpg?v=${OG_V}`, alt: OG_ALT }],
    },
    robots: noindex ? { index: false, follow: true } : undefined,
  };
}

export const siteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: BRAND.name,
  url: BRAND.url,
  description: HOME_DESCRIPTION,
  ...(BRAND.hasX || hasGithub ? { sameAs: [...(BRAND.hasX ? [BRAND.x] : []), ...(hasGithub ? [BRAND.github] : [])] } : {}),
  about: { "@type": "Thing", name: `Token approvals on ${CHAIN.name}` },
};

export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
  };
}

/** JSON-LD as an inline script body; "<" escaped so text can never close the tag. */
export const ldJson = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, "\\u003c") });
