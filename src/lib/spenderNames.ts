import { UNIVERSE_SPENDERS } from "@/config/universe.generated";

/*
 * Names shown for a spender. `label` comes only from the curated spender list in this repository (address-matched). A name
 * read from Sourcify or Blockscout is chosen by whoever deployed the contract, so it is returned separately as a
 * self-declared name, and flagged when it matches a curated label while the address is a different one:
 *   - "unique": the name belongs to one protocol (e.g. AquaRouter) -> warning chip;
 *   - "template": a name every fork keeps (SwapRouter02, NonfungiblePositionManager, ...) -> informational chip, because a
 *     legitimate fork and an approval-phishing contract both carry it; the visitor still sees it is not the listed address.
 * Neither changes the score.
 */

const LABELLED = UNIVERSE_SPENDERS.filter((s): s is typeof s & { label: string } => typeof s.label === "string" && s.label.length > 0);
const CURATED = new Map(LABELLED.map((s) => [s.address.toLowerCase(), s.label]));
const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Proxy library names: carry no identity at all, never flagged. */
const PROXY = /^(erc1967proxy|transparentupgradeableproxy|proxy|beaconproxy|uupsproxy)$/;
/** Template names that forks of well-known protocols keep: flagged as information only. */
const TEMPLATE =
  /^(nonfungiblepositionmanager|swaprouter|swaprouter0[12]|v3swaprouter|uniswapv2router0[12]|universalrouter|router|vault|vaultv[0-9]|multicall[0-9]?|quoter|quoterv2|diamond)$/;
const CURATED_LABELS = new Map(LABELLED.filter((s) => !PROXY.test(norm(s.label))).map((s) => [norm(s.label), s.label]));

export type ClashKind = "template" | "unique";
export type SpenderNames = { label: string | null; declaredName: string | null; nameClash: string | null; clashKind: ClashKind | null };

export function spenderNames(address: string, declaredName: string | null): SpenderNames {
  const label = CURATED.get(address.toLowerCase()) ?? null;
  const declared = declaredName ? declaredName.slice(0, 64) : null;
  let nameClash: string | null = null;
  let clashKind: ClashKind | null = null;
  if (!label && declared) {
    const n = norm(declared);
    const hit = CURATED_LABELS.get(n);
    if (hit) {
      nameClash = hit;
      clashKind = TEMPLATE.test(n) ? "template" : "unique";
    }
  }
  return { label, declaredName: declared, nameClash, clashKind };
}
