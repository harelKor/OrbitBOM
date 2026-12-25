"use client";

import { useState } from "react";
import { Icon } from "./Icon";

// A long list that starts folded on phones and is always open on wider screens (the robot page's
// All parts was 45 phone screens long, 2026-12-25). Hidden by CSS, so the first paint is right.
export function PhoneFold({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="space-y-3">
      <h2 className="hidden text-lg font-semibold md:block">{title}</h2>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press panel flex min-h-14 w-full items-center gap-3 px-4 text-left md:hidden">
        <Icon name="chevron" className={`h-5 w-5 shrink-0 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
        <span className="flex-1 font-semibold">{title}</span>
        <span className="font-mono text-muted tabular-nums">{count}</span>
      </button>
      <div className={open ? "" : "max-md:hidden"}>{children}</div>
    </section>
  );
}
