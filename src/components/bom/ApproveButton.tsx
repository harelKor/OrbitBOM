"use client";

import { Suspense, lazy, useEffect, useState } from "react";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { warmUp } from "@/components/ui/warmUp";
import { useWaitingParts } from "./CardSuggest";
import type { CardPart } from "./types";

// The deck brings the 3D view, the drawing and the part window with it, so it isn't part of every
// robot and system page: it loads in idle time while the button shows, or at the first tap.
const loadDeck = () => import("./ApproveDeck");
const ApproveDeck = lazy(() => loadDeck().then((m) => ({ default: m.ApproveDeck })));

// The toolbar's glowing Approve; the deck it opens is described in ApproveDeck.tsx.
export function ApproveButton({ parts }: { parts: CardPart[] }) {
  const waiting = useWaitingParts(parts);
  const [open, setOpen] = useState<string[] | null>(null);
  const any = waiting.length > 0;
  useEffect(() => {
    if (any) warmUp(loadDeck);
  }, [any]);
  if (!any && !open) return null;
  return (
    <>
      {any && (
        <button
          type="button"
          onClick={() => setOpen(waiting.map((p) => p.id))}
          title="Go through the suggested parts: swipe right to approve, left to reject"
          className="approve-glow press inline-flex items-center gap-1.5 rounded-full border border-emerald-400 bg-emerald-500 px-3.5 py-1.5 text-sm font-semibold text-white active:scale-[0.98] pointer-coarse:min-h-9"
        >
          <CheckIcon className="h-4 w-4" />
          Approve
          <span className="rounded-full bg-white/25 px-1.5 text-xs tabular-nums">{waiting.length}</span>
        </button>
      )}
      {open && (
        <Suspense fallback={null}>
          <ApproveDeck ids={open} parts={parts} onClose={() => setOpen(null)} />
        </Suspense>
      )}
    </>
  );
}
