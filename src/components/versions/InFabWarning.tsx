"use client";

import { useEffect, useState } from "react";
import type { FabNow } from "@/app/api/fab-now/route";
import { Triangle } from "./FabChanged";

// The parts being made (or waiting to be) right now, by part id and by 3D model key, for the Commit
// windows' warning. Read when the window opens, so the statuses are today's, not the check's.
export function useFabNow(owner: { system: string } | { robot: string }, on: boolean) {
  const [found, setFound] = useState<Map<string, FabNow>>(() => new Map());
  const query = new URLSearchParams(owner).toString();
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    fetch(`/api/fab-now?${query}`)
      .then((res) => (res.ok ? (res.json() as Promise<{ parts: FabNow[] }>) : null))
      .then((r) => !cancelled && r && setFound(new Map(r.parts.flatMap((p) => [[p.id, p] as const, ...(p.key ? [[p.key, p] as const] : [])]))))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [query, on]);
  return found;
}

const IN: Record<FabNow["place"], string> = { "Shop Fab": "In Shop Fab now", "Factory Fab": "In Factory Fab now", "3D Printing": "In 3D Printing now" };

// A changed part that is in fab right now (Harel, 2026-12-22): a red band across its box, open or
// folded. `next` says what the shop does with the change.
export function InFabWarning({ fab, next }: { fab: FabNow; next: string }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 bg-red-600 px-3 py-2 text-white">
      <Triangle className="mt-0.5 h-6 w-6" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-base leading-tight font-bold">
          <span>{IN[fab.place]}</span>
          <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold">{fab.status}</span>
        </p>
        <p className="mt-0.5 text-[0.8125rem]">{next}</p>
      </div>
    </div>
  );
}

// How many of the listed changes are in fab, beside the window's other counts.
export function InFabCount({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white tabular-nums">
      <Triangle className="h-3 w-3" />
      {n === 1 ? "1 part in fab now" : `${n} parts in fab now`}
    </span>
  );
}
