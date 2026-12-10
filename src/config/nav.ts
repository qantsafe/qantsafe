export const NAV = [
  { href: "/check", label: "Check" },
  { href: "/reports", label: "Reports" },
  { href: "/docs", label: "How it works" },
  { href: "/evidence", label: "Evidence" },
  { href: "/token", label: "Token" },
] as const;

/** Public routes for the sitemap (address and spender pages are reached from a check, not listed). */
export const ROUTES = ["/", "/check", "/reports", "/docs", "/evidence", "/roadmap", "/token"];
