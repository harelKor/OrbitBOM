"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { placeOf } from "@/lib/qa/places";
import { walk } from "@/lib/drawing/walk";
import type { Drawing } from "@/lib/drawing/types";
import { PlaceMarks } from "./PlaceMarks";
import { ZoomStage } from "./ZoomStage";

// A drawing on a phone (Harel, 2027-01-01): it opens on the first view, big enough to read, and Next goes from
// size to size with the size written large below, so one hand can hold the caliper.
export function SheetWalk({ drawing, children }: { drawing: Drawing; children: React.ReactNode }) {
  const stops = useMemo(() => walk(drawing), [drawing]);
  const [at, setAt] = useState(0); // -1: the whole sheet
  const stop = at < 0 ? undefined : stops[Math.min(at, stops.length - 1)];
  const { w, h } = drawing.sheet;
  const show = useMemo(() => (stop ? { x0: stop.near.x0 / w, y0: stop.near.y0 / h, x1: stop.near.x1 / w, y1: stop.near.y1 / h } : null), [stop, w, h]);
  const place = useMemo(() => (stop?.id ? placeOf(drawing, [stop.id]) : null), [drawing, stop]);
  const sizes = stops.filter((s) => s.id);
  const arrow = "btn h-12 w-14 shrink-0 justify-center px-0 active:scale-[0.98]";
  return (
    <div className="flex h-[calc(100dvh-9rem)] flex-col gap-2">
      <ZoomStage aspect={w / h} show={show} controls className="min-h-0 flex-1 rounded-md border border-line bg-white">
        <div className="relative h-full w-full">
          {children}
          {place && <PlaceMarks place={place} sheet={drawing.sheet} />}
        </div>
      </ZoomStage>
      {stops.length > 0 && (
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" className={arrow} disabled={at < 0} onClick={() => setAt(at - 1)} aria-label="Previous size">
            <Icon name="arrow" className="h-5 w-5 rotate-180" />
          </button>
          <div className="min-w-0 flex-1 text-center">
            {stop?.id ? (
              <>
                <div translate="no" dir="ltr" className="truncate font-mono text-xl leading-tight font-bold text-fg tabular-nums">{stop.label}</div>
                <div className="text-xs text-muted tabular-nums">{`${sizes.indexOf(stop) + 1} of ${sizes.length}`}</div>
              </>
            ) : (
              <div className="font-semibold text-fg">{stop ? `View ${stop.n}` : "Whole sheet"}</div>
            )}
          </div>
          <button type="button" className={arrow} disabled={at >= stops.length - 1} onClick={() => setAt(at + 1)} aria-label="Next size">
            <Icon name="arrow" className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}
