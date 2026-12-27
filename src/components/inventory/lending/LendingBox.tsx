"use client";

import Link from "next/link";
import { collageGrid } from "@/components/fab/collage";
import { Icon } from "@/components/ui/Icon";

// Home's Lent items box, at the bottom of Inventory: how many lends are out and a few of their
// parts; it opens the Lending page (Harel, 2026-12-04).
// `borrowed`: open borrows from other teams (Lend to us, Harel 2026-12-17); `giveBack`: those of
// them past their give-back day.
export type LendingSummary = { open: number; parts: number; overdue: number; thumbs: string[]; borrowed?: number; giveBack?: number };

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
            <Icon name="lend" className="h-7 w-7" />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block display text-lg leading-tight text-fg sm:text-xl">Lent items</span>
        <span className="block text-xs text-muted">
          {summary.open ? (
            <>
              <span className="font-mono tabular-nums">{summary.open}</span> lend{summary.open === 1 ? "" : "s"} out ·{" "}
              <span className="font-mono tabular-nums">{summary.parts}</span> part{summary.parts === 1 ? "" : "s"}
              {summary.overdue > 0 && <span className="font-semibold text-rose-500"> · {summary.overdue} overdue</span>}
            </>
          ) : !summary.borrowed ? (
            "Nothing out. Parts lent to teams or taken for something else show here."
          ) : (
            "Nothing out"
          )}
          {!!summary.borrowed && (
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              {" · "}
              <span className="font-mono tabular-nums">{summary.borrowed}</span> borrowed from teams
            </span>
          )}
          {!!summary.giveBack && <span className="font-semibold text-rose-500"> · {summary.giveBack} to give back</span>}
        </span>
      </span>
      <Icon name="arrow" className="h-5 w-5 shrink-0 text-muted" />
    </Link>
  );
}
