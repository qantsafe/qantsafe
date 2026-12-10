import { UNIVERSE_SPENDERS } from "@/config/universe.generated";

/*
 * Names shown for a spender. `label` comes only from the curated spender list in this repository (address-matched). A name
 * read from Sourcify or Blockscout is chosen by whoever deployed the contract, so it is returned separately as a
 * self-declared name, and flagged when it copies a curated label while the address is a different one.
 */

const LABELLED = UNIVERSE_SPENDERS.filter((s): s is typeof s & { label: string } => typeof s.label === "string" && s.label.length > 0);
const CURATED = new Map(LABELLED.map((s) => [s.address.toLowerCase(), s.label]));
/** Generic library names many unrelated contracts share: not a sign of copying. */
const GENERIC = /^(erc1967proxy|transparentupgradeableproxy|proxy|beaconproxy|uupsproxy)$/;
const CURATED_LABELS = new Map(LABELLED.filter((s) => !GENERIC.test(s.label.toLowerCase())).map((s) => [s.label.toLowerCase().replace(/[^a-z0-9]/g, ""), s.label]));

export type SpenderNames = { label: string | null; declaredName: string | null; nameClash: string | null };

export function spenderNames(address: string, declaredName: string | null): SpenderNames {
  const label = CURATED.get(address.toLowerCase()) ?? null;
  const declared = declaredName ? declaredName.slice(0, 64) : null;
  let nameClash: string | null = null;
  if (!label && declared) {
    const hit = CURATED_LABELS.get(declared.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (hit) nameClash = hit;
  }
  return { label, declaredName: declared, nameClash };
}
