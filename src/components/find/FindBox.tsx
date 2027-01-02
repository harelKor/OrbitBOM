"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/Icon";

// Find it on the Inventory home, under Lent items.
export function FindBox({ played }: { played: { points: number; outOf: number } | null }) {
  return (
    <Link href="/inventory/find" className="card-interactive flex min-w-0 items-center gap-3 p-3 active:scale-[0.98] sm:gap-4 sm:px-4">
      <span className="thumb-well flex h-16 w-16 shrink-0 items-center justify-center rounded-xl text-accent">
        <Icon name="map" className="h-7 w-7" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block display text-lg leading-tight text-fg sm:text-xl">Find it</span>
        {played ? (
          <span className="block text-xs text-muted">
            <span>Today:</span>{" "}
            <bdi dir="ltr" className="font-mono tabular-nums">
              {played.points}/{played.outOf}
            </bdi>
          </span>
        ) : (
          <span className="block text-xs text-muted">Five items a day: do you know which drawer they are in?</span>
        )}
      </span>
      <Icon name="arrow" className="h-5 w-5 shrink-0 text-muted" />
    </Link>
  );
}
