import { UNIVERSE_SPENDERS } from "@/config/universe.generated";

/*
 * Names shown for a spender. `label` comes only from the curated spender list in this repository (address-matched). A name
 * read from Sourcify or Blockscout is chosen by whoever deployed the contract, so it is returned separately as a
 * self-declared name. When it matches a curated label while the address is a different one, it is flagged:
 *   - "known-fork": the address is in KNOWN_FORKS (curated by address, with its source) -> neutral chip;
 *   - "unknown": any other address -> warning chip, template names included: a phishing spender can name itself
 *     "SwapRouter02", so the tone is never chosen by the name, which the deployer controls.
 * Neither changes the score. Proxy library names carry no identity and are never flagged.
 */

const LABELLED = UNIVERSE_SPENDERS.filter((s): s is typeof s & { label: string } => typeof s.label === "string" && s.label.length > 0);
const CURATED = new Map(LABELLED.map((s) => [s.address.toLowerCase(), s.label]));
const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
const PROXY = /^(erc1967proxy|transparentupgradeableproxy|proxy|beaconproxy|uupsproxy)$/;
const CURATED_LABELS = new Map(LABELLED.filter((s) => !PROXY.test(norm(s.label))).map((s) => [norm(s.label), s.label]));

/**
 * Legitimate forks that reuse a listed contract name, curated by ADDRESS (never by name). Add an entry only after reading the
 * address on chain (code, deployer, the protocol's own docs or verified source) and cite that source. Empty on 11 Dec 2026:
 * no fork address was verified yet.
 */
export type KnownFork = { address: `0x${string}`; protocol: string; source: string };
export const KNOWN_FORKS: KnownFork[] = [];

export type ClashKind = "known-fork" | "unknown";
export type SpenderNames = { label: string | null; declaredName: string | null; nameClash: string | null; clashKind: ClashKind | null };

export function spenderNames(address: string, declaredName: string | null, forks: KnownFork[] = KNOWN_FORKS): SpenderNames {
  const a = address.toLowerCase();
  const label = CURATED.get(a) ?? null;
  const declared = declaredName ? declaredName.slice(0, 64) : null;
  let nameClash: string | null = null;
  let clashKind: ClashKind | null = null;
  if (!label && declared) {
    const hit = CURATED_LABELS.get(norm(declared));
    if (hit) {
      nameClash = hit;
      clashKind = forks.some((f) => f.address.toLowerCase() === a) ? "known-fork" : "unknown";
    }
  }
  return { label, declaredName: declared, nameClash, clashKind };
}
