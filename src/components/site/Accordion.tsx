"use client";

import { useState } from "react";

/** Numbered list; one item open at a time, with a rule that grows under the open title. Closed bodies stay in the DOM. */
export function Accordion({ items, first = 0 }: { items: { title: string; body: React.ReactNode }[]; first?: number }) {
  const [open, setOpen] = useState(first);
  return (
    <div className="border-t border-line" data-testid="accordion">
      {items.map((it, i) => (
        <div key={it.title} className="qs-acc-item" data-open={open === i}>
          <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span className="num">{String(i + 1).padStart(2, "0")}</span>
            <span className="ttl">{it.title}</span>
          </button>
          <div className="qs-acc-rule" />
          <div className="qs-acc-body">
            <div>
              <div className="qs-body pb-6 pl-[42px] pt-3">{it.body}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
