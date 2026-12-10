/*
 * Fixed Robinhood Chain (4663) addresses and event topics the scanner uses. Every address was read from the chain on 10 Dec 2026
 * (eth_getCode, symbol/decimals, Chainlink description()); see referensi/REVIEW.txt.
 */

/** Uniswap's canonical Permit2, deployed at the same address on Robinhood Chain (code present, Sourcify runtime match). */
export const PERMIT2 = "0x000000000022d473030f116ddee9f6b43ac78ba3" as const;
/** Multicall3, canonical address. */
export const MULTICALL3 = "0xca11bde05977b3631167028862be2a173976ca11" as const;
/** Chainlink ETH / USD standard proxy on Robinhood Chain, 8 decimals. */
export const ETH_USD_FEED = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9" as const;

/** ERC-20 Approval(address indexed owner, address indexed spender, uint256 value). ERC-721 uses the same topic with 4 topics. */
export const TOPIC_APPROVAL = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925" as const;
/** Permit2 Approval(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration). */
export const TOPIC_P2_APPROVAL = "0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b" as const;
/** Permit2 Permit(address indexed owner, address indexed token, address indexed spender, uint160 amount, uint48 expiration, uint48 nonce). */
export const TOPIC_P2_PERMIT = "0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec" as const;
/** Permit2 Lockdown(address indexed owner, address token, address spender). */
export const TOPIC_P2_LOCKDOWN = "0x89b1add15eff56b3dfe299ad94e01f2b52fbcb80ae1a3baea6ae8c04cb2b98a4" as const;
/** ERC-20 Transfer(address indexed from, address indexed to, uint256 value). */
export const TOPIC_TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as const;

/** Largest block span the official RPC accepts for one getLogs with an address filter and one value per topic position. */
export const LOG_SPAN = 10_000_000;
/** Largest span without an address filter. */
export const LOG_SPAN_NO_ADDRESS = 30_000;
/** Most logs one getLogs may return on the official RPC. */
export const LOG_LIMIT = 10_000;
/** Max uint256 and the Permit2 max (uint160): both count as "unlimited". */
export const MAX_UINT256 = (1n << 256n) - 1n;
export const MAX_UINT160 = (1n << 160n) - 1n;
