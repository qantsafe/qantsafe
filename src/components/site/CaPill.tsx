"use client";

import { useState } from "react";
import { BRAND, TOKEN, explorerToken } from "@/config/brand";
import { CheckIcon, CopyIcon } from "@/components/site/Icons";

/* The token address, copyable. Before launch it says TBA and copies nothing. */
export function CaPill({ testid = "ca-pill" }: { testid?: string }) {
  const [done, setDone] = useState(false);
  const live = TOKEN.isLive;
  return (
    // Live on narrow screens: label and actions share the first row and the full address takes its own row below, so the long
    // label ($QANTSAFE CA) never squeezes the address into a column of a few characters. From sm up it is one row.
    <div
      className={`flex min-w-0 items-center gap-2 border border-line bg-white/[0.03] py-1.5 pl-4 pr-1.5 ${live ? "flex-wrap rounded-2xl sm:flex-nowrap sm:rounded-full" : "rounded-full"}`}
      data-testid={testid}
    >
      <span className={`qs-label shrink-0 ${live ? "mr-auto sm:mr-0" : ""}`}>{BRAND.symbol} CA</span>
      <span className={`qs-mono min-w-0 text-[12.5px] ${live ? "order-last basis-full pb-1 pr-2 [overflow-wrap:anywhere] sm:order-none sm:basis-auto sm:flex-1 sm:pb-0 sm:pr-0" : "flex-1 truncate"}`}>{live ? BRAND.ca : "TBA — not launched yet"}</span>
      {live ? (
        <>
          <button
            type="button"
            className="qs-iconbtn"
            aria-label="Copy token address"
            onClick={() => {
              navigator.clipboard?.writeText(BRAND.ca).then(() => {
                setDone(true);
                setTimeout(() => setDone(false), 1500);
              });
            }}
          >
            {done ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          </button>
          <a className="qs-label px-2 hover:text-ink" href={explorerToken(BRAND.ca)} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </>
      ) : null}
    </div>
  );
}
