// Single place to change project identity. Everything on the site reads from here.
// To publish the real token contract address, replace the value of CA below. The header pill, the footer, the token page
// and every explorer link derive from it. Anything that is not a 0x + 40 hex address is treated as "not launched yet".

/**
 * Contract address of $QANTSAFE on Robinhood Chain (owner, 13 Dec 2026; on chain: name "QANTSAFE", symbol "QANTSAFE", 18 decimals,
 * 1,000,000,000 supply). Anything that is not 0x + 40 hex reads as not launched.
 */
const CA: string = "0xb5aa5c972a1a9a832ad467bbf42b2c9e146c6c09";

/**
 * True once the domain serves this site. While false, pages carry noindex and a production *.vercel.app host is served as is
 * instead of redirecting to a domain that does not serve the site.
 * 12 Dec 2026: qantsafe.xyz and www serve the site (self-hosted on Coolify behind Cloudflare, /api/health ok), so true.
 */
export const DOMAIN_LIVE = true;

export const isAddress = (v: string): v is `0x${string}` => /^0x[0-9a-fA-F]{40}$/.test(v);

const NAME = "QantSafe";
/** Short name for the nav and tight spaces. */
const SHORT = "QantSafe";
const SLUG = "qantsafe";
/** Shown upper case everywhere. The only place the ticker is written. Matches the token's on-chain symbol (13 Dec 2026). */
const TICKER = "QANTSAFE";
const DOMAIN = "qantsafe.xyz";
/** X account of the project (x.com/qantsafexyz, owner decision 13 Dec 2026; the empty @qantsafe account is not linked). Empty hides X links, twitter:site and sameAs. */
const X_HANDLE: string = "qantsafexyz";

export const BRAND = {
  name: NAME,
  short: SHORT,
  slug: SLUG,
  ticker: TICKER,
  symbol: `$${TICKER}`,
  domain: DOMAIN,
  url: `https://${DOMAIN}`,
  /** Token name as the owner wrote it ("qantsafe"), shown with the brand spelling. */
  tokenName: "QantSafe",
  slogan: "The token approvals you gave on Robinhood Chain, with a risk score you can read.",
  tagline: "Revoke them in as few confirmations as your wallet allows.",
  category: "Token approval checker and revoke tool",
  chainName: "Robinhood Chain",
  description: `${NAME} lists the token approvals an address has given on Robinhood Chain (ERC-20 approve and Permit2), reads each allowance live from the chain, prices what a spender could take with Chainlink feeds, scores the risk with an open formula, and lets the owner revoke from their own wallet.`,
  x: X_HANDLE ? `https://x.com/${X_HANDLE}` : "",
  hasX: X_HANDLE.length > 0,
  xHandle: X_HANDLE ? `@${X_HANDLE}` : "",
  /** Public source repository (owner 12 Dec 2026). Empty hides the footer link, sameAs, llms.txt and /api/proof source. */
  github: "https://github.com/qantsafe/qantsafe" as string,
  ca: CA,
} as const;

/** True once BRAND.github points at an actual repository (owner/name), not empty or the bare host. */
export const hasGithub = /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(BRAND.github);

// Public endpoints are the default. An operator can point the site at a private RPC with ROBINHOOD_RPC_URL
// (server) / NEXT_PUBLIC_ROBINHOOD_RPC_URL (browser). Both are optional.
const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";

export const CHAIN = {
  id: 4663,
  hex: "0x1237",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  decimals: 18,
  publicRpc: PUBLIC_RPC,
  rpc: process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC,
  /** Second public endpoint, used for reads only when the first one fails. */
  fallbackRpc: "https://robinhood-rpc.publicnode.com",
  /** Third read endpoint for server code (some networks intercept the official host). */
  spareRpc: "https://robinhood.drpc.org",
  explorer: "https://robinhoodchain.blockscout.com",
} as const;

/** wallet_addEthereumChain parameters, used when the wallet does not know the chain yet (error 4902). */
export function addChainParams() {
  return {
    chainId: CHAIN.hex,
    chainName: CHAIN.name,
    rpcUrls: [CHAIN.publicRpc],
    blockExplorerUrls: [CHAIN.explorer],
    nativeCurrency: { name: "Ether", symbol: CHAIN.nativeSymbol, decimals: CHAIN.decimals },
  };
}

/** RPC for server code: the private endpoint when set, else the public one. */
export function serverRpc() {
  return process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC;
}

export const TOKEN = {
  get isLive() {
    return isAddress(BRAND.ca);
  },
  get explorerUrl() {
    return isAddress(BRAND.ca) ? explorerToken(BRAND.ca) : null;
  },
};

export function explorerAddress(address: string) {
  return `${CHAIN.explorer}/address/${address}`;
}
export function explorerToken(address: string) {
  return `${CHAIN.explorer}/token/${address}`;
}
export function explorerTx(hash: string) {
  return `${CHAIN.explorer}/tx/${hash}`;
}
export function shortAddress(address: string, head = 6, tail = 4) {
  if (address.length <= head + tail + 2) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/**
 * Chart links: DEXTools only. Robinhood Chain is listed there under the chain slug "robinhood".
 */
export const DEXTOOLS_CHAIN = "robinhood";
export function chartUrl(address: string): string | null {
  return isAddress(address) ? `https://www.dextools.io/app/en/${DEXTOOLS_CHAIN}/pair-explorer/${address.toLowerCase()}` : null;
}

/**
 * Where $QANTSAFE trades: Pons on Robinhood Chain, as for the owner's other launches. While the CA is not an address, the buy
 * button opens the launchpad home and says "At launch"; with the CA set it opens the token's Pons page.
 * QantSafe never needs the token: checking and revoking are free (only gas).
 */
export const LAUNCHPAD = {
  name: "Pons",
  home: "https://ponsfamily.com/launchpad",
  tokenUrl: (address: string) => `https://ponsfamily.com/launchpad/${address.toLowerCase()}`,
} as const;

export function buyUrl(): string {
  return isAddress(BRAND.ca) ? LAUNCHPAD.tokenUrl(BRAND.ca) : LAUNCHPAD.home;
}
