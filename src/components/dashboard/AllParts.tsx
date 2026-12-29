"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useFilters } from "@/components/shell/FilterContext";
import { Icon } from "@/components/ui/Icon";
import { usePhone } from "@/components/ui/usePhone";

// Opened on this visit to the app: coming Back from a part finds the list as it was left.
const opened = new Set<string>();

// The dashboard's All parts. On a phone it starts closed (Harel, 2026-12-29): open, it made the page
// about 45 screens long. A search or a link to one of its parts opens it. A computer always shows it.
export function AllParts({ robotId, count, children }: { robotId: string; count: number; children: React.ReactNode }) {
  const phone = usePhone();
  const { filters } = useFilters();
  const view = useSearchParams().get("view");
  const [open, setOpen] = useState(() => opened.has(robotId));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    if (window.location.hash.startsWith("#part-")) setOpen(true);
  }, []);
  const shown = open || !!filters.q.trim() || !!view;
  const toggle = () => {
    if (open) opened.delete(robotId);
    else opened.add(robotId);
    setOpen(!open);
  };
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold max-sm:hidden">All parts</h2>
      <button type="button" onClick={toggle} aria-expanded={shown} className="panel press flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left active:scale-[0.98] sm:hidden">
        <Icon name="chevron" className={`h-5 w-5 shrink-0 text-subtle transition-transform ${shown ? "rotate-90" : ""}`} />
        <span className="flex-1 text-lg font-semibold">All parts</span>
        <span className="font-mono font-semibold text-accent tabular-nums">{count}</span>
      </button>
      {/* Hidden by width first, so the list never flashes before the page knows it's a phone. */}
      {(shown || !phone) && <div className={shown ? "" : "max-sm:hidden"}>{children}</div>}
    </section>
  );
}
