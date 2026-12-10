import { PERMIT2 } from "@/config/chainfacts";

/*
 * The age of an approval comes from the newest approval log the scan found for that pair. If a block range of the same log
 * source (Permit2 for Permit2 pairs, the token for ERC-20 pairs) could not be read and lies after that log, a newer approval
 * may sit inside the gap: the age is then not confirmed, and the age rules of the score are not applied.
 */

export type AgeGap = { address: string; from: number; to: number };

export function ageUnconfirmed(pair: { kind: "erc20" | "permit2"; token: string; block?: number }, gaps: AgeGap[]): boolean {
  const source = (pair.kind === "permit2" ? PERMIT2 : pair.token).toLowerCase();
  const after = pair.block ?? -1;
  return gaps.some((g) => g.address.toLowerCase() === source && g.to > after);
}
