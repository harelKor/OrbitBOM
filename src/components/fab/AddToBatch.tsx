"use client";

import { useState } from "react";
import { partTitle } from "@/components/bom/types";
import { Dialog } from "@/components/Dialog";
import { CheckBadge } from "@/components/ui/CheckBadge";
import { statusQuantity } from "@/lib/status";
import type { AlsoHere } from "./workModel";

// "I'm on it" on a part while more parts of its material wait at that machine (Harel, 2026-12-30): they
// can come along in the same batch. All are picked at first; a press leaves one out and dims it.
// Closing the window takes nothing, the pressed part neither.
export function AddToBatch({ others, taking, joins, material, busy, onTake, onClose }: {
  others: AlsoHere[];
  taking: number; // the parts of the card that was pressed
  joins: boolean; // they go into the batch of this material the member is already making
  material: string;
  busy: boolean;
  onTake: (picked: AlsoHere[]) => void;
  onClose: () => void;
}) {
  const [out, setOut] = useState<ReadonlySet<string>>(() => new Set());
  const picked = others.filter((o) => !out.has(o.part.id));
  const flip = (id: string) =>
    setOut((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const n = taking + picked.length;
  return (
    <Dialog open onClose={onClose} title={joins ? "Add to your batch?" : "Add to new batch?"} sheet width="w-[min(38rem,calc(100vw-2rem))]">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span dir="auto" translate="no" className="min-w-0 truncate text-sm font-semibold text-fg-2">{material}</span>
          <button type="button" className="btn min-h-9 shrink-0" onClick={() => setOut(picked.length ? new Set(others.map((o) => o.part.id)) : new Set())}>
            {picked.length ? "Deselect all" : "Select all"}
          </button>
        </div>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {others.map(({ part }) => {
            const on = !out.has(part.id);
            return (
              <li key={part.id} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => flip(part.id)}
                  className={`press relative flex w-full flex-col overflow-hidden rounded-xl border bg-surface text-left transition-opacity duration-150 active:scale-[0.98] ${on ? "border-accent ring-1 ring-accent" : "border-line-strong opacity-40"}`}
                >
                  <span className="thumb-well flex aspect-[4/3] w-full items-center justify-center">
                    {part.thumbUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
                      <img src={part.thumbUrl} alt="" loading="lazy" className="thumb-edge h-full w-full object-contain p-1.5" />
                    )}
                  </span>
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-[#111318]/85 px-1.5 py-0.5 text-[0.6875rem] font-bold text-white tabular-nums">×{statusQuantity(part)}</span>
                  <CheckBadge checked={on} className="absolute top-1.5 right-1.5 h-6! w-6!" />
                  <span dir="auto" translate="no" className="line-clamp-2 min-h-[2.5em] w-full px-2 py-1 text-xs leading-tight font-semibold break-words text-fg">{partTitle(part)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="sticky bottom-0 z-[1] -mx-5 -mb-5 border-t border-line bg-surface px-5 py-3 max-sm:-mx-4 max-sm:-mb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className="btn-primary min-h-12 w-full justify-center gap-2 text-base font-bold active:scale-[0.98]" disabled={busy} onClick={() => onTake(picked)}>
            {busy ? (
              "Starting…"
            ) : (
              <>
                <span>I&apos;m on it</span>
                <span className="font-semibold opacity-80">{n === 1 ? "1 part" : `${n} parts`}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
