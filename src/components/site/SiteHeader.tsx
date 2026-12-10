"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { NAV } from "@/config/nav";
import { Wordmark } from "@/components/site/Mark";
import { CloseIcon, MenuIcon } from "@/components/site/Icons";
import { NavWallet } from "@/components/wallet/WalletButton";

/* A rounded header card inset from the page edges that docks into a full-width bar once the page scrolls. */
export function SiteHeader() {
  const path = usePathname();
  const [docked, setDocked] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setDocked(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const current = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  return (
    <header className="qs-header" data-docked={docked}>
      <div className="qs-header-card mx-auto max-w-[1400px]">
        <Link href="/" aria-label="QantSafe home" className="shrink-0">
          <Wordmark />
        </Link>
        <nav className="qs-nav hidden flex-1 items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={current(n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <Link href="/check" className="qs-btn qs-btn-ghost qs-btn-sm hidden md:inline-flex">
            Check an address
          </Link>
          <NavWallet />
          <button type="button" className="qs-iconbtn lg:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? <CloseIcon size={18} /> : <MenuIcon size={18} />}
          </button>
        </div>
      </div>
      {open ? (
        <nav className="qs-nav mx-[14px] mt-2 grid gap-1 rounded-2xl border border-line bg-panel p-3 lg:hidden" aria-label="Mobile" onClick={() => setOpen(false)}>
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={current(n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
          <Link href="/roadmap">Roadmap</Link>
        </nav>
      ) : null}
    </header>
  );
}
