"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

declare global {
  interface Window {
    __qsMotion?: boolean;
  }
}

/*
 * Reveal-on-scroll and the hero entrances. Elements are hidden only under html.js
 * (set before paint by MOTION_BOOT) and shown here; a fallback timer shows everything if an observer never fires.
 */
export function Motion() {
  const path = usePathname();
  useEffect(() => {
    window.__qsMotion = true;
    const root = document.documentElement;
    if (!root.classList.contains("js")) return;
    const show = (el: Element) => el.classList.add("on");
    requestAnimationFrame(() => document.querySelectorAll(".qs-rise").forEach(show));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            show(e.target);
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 },
    );
    const watch = () => document.querySelectorAll("[data-reveal]:not(.on)").forEach((el) => io.observe(el));
    watch();
    // Content that arrives later (live data) is picked up too.
    const mo = new MutationObserver(watch);
    mo.observe(document.body, { childList: true, subtree: true });
    const fallback = setTimeout(() => document.querySelectorAll("[data-reveal]").forEach(show), 2500);
    return () => {
      io.disconnect();
      mo.disconnect();
      clearTimeout(fallback);
    };
  }, [path]);
  return null;
}
