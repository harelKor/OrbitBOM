"use client";

import Link from "next/link";
import { collageGrid } from "@/components/fab/collage";
import { Icon } from "@/components/ui/Icon";

// Home's Lent to teams box, at the bottom of Inventory: how many lends are out and a few of their
// parts; it opens the Lending page (Harel, 2026-12-04).
export type LendingSummary = { open: number; parts: number; overdue: number; thumbs: string[] };

export function LendingBox({ summary }: { summary: LendingSummary }) {
  const thumbs = summary.thumbs.slice(0, 4);
  return (
    <Link href="/inventory/lending" className="card-interactive flex min-w-0 items-center gap-3 p-3 active:scale-[0.98] sm:gap-4 sm:px-4">
      <span className="thumb-well grid h-16 w-16 shrink-0 gap-px overflow-hidden rounded-xl" style={collageGrid(Math.max(thumbs.length, 1))}>
        {thumbs.length ? (
          thumbs.map((url, i) => (
            <span key={i} className="flex min-h-0 items-center justify-center bg-well">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
              <img src={url} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />
            </span>
          ))
        ) : (
          <span className="flex items-center justify-center text-subtle">
            <Icon name="users" className="h-7 w-7" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block display text-lg leading-tight text-fg sm:text-xl">Lent to teams</span>
        <span className="block text-xs text-muted">
          {summary.open ? (
            <>
              <span className="font-mono tabular-nums">{summary.open}</span> lend{summary.open === 1 ? "" : "s"} out ·{" "}
              <span className="font-mono tabular-nums">{summary.parts}</span> part{summary.parts === 1 ? "" : "s"}
              {summary.overdue > 0 && <span className="font-semibold text-rose-500"> · {summary.overdue} overdue</span>}
            </>
          ) : (
            "Nothing out. Lend parts to another team from here."
          )}
        </span>
      </span>
      <Icon name="arrow" className="h-5 w-5 shrink-0 text-muted" />
    </Link>
  );
}
