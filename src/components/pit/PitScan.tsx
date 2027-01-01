"use client";

// Scanning ticks the Pit list (Harel, 2026-12-31): Inventory's camera, one thing after another, each
// scan ticking its line at the stage shown (Packed, Second check or Came back). An item of the
// inventory ticks the line linked to it, or one of the same name; a made part's sticker ticks its
// spare line. The tick is the page's own (`onTick`: shown at once, saved through tickPitLine, which
// checks `work` and that the event is open).

import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Scanner } from "@/components/inventory/scan/Scanner";
import type { InvCategory, Item, Location } from "@/components/inventory/types";
import { toast } from "@/components/ui/Toaster";
import type { PitLine } from "@/lib/data/pit";
import { matchesSearch } from "@/lib/inventory/searchWords";
import { STAGES, type Stage } from "@/lib/pit/stages";
import { atStage, linesOfItem } from "@/lib/pit/view";

type ShelfData = { items: Item[]; categories: InvCategory[]; locations: Location[] };
const NONE: ShelfData = { items: [], categories: [], locations: [] };

// `noneYet`: what to say of a line this stage doesn't ask about (never packed, so it can't come back).
export function PitScan({ lines, stage, noneYet, onTick, onClose }: { lines: PitLine[]; stage: Stage; noneYet: string | null; onTick: (line: PitLine, what: Stage) => void; onClose: () => void }) {
  const [shelf, setShelf] = useState<ShelfData | null>(null);
  const [failed, setFailed] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    let gone = false;
    fetch("/api/inventory/shelf")
      .then((r) => (r.ok ? (r.json() as Promise<ShelfData>) : null))
      .catch(() => null)
      .then((s) => {
        if (gone) return;
        if (s) setShelf(s);
        else setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, []);
  const label = STAGES.find((s) => s.key === stage)!.label;
  const tickFirst = (on: PitLine[]) => {
    if (!on.length) return toast("That isn't on this list.", true);
    const found = atStage(on, stage);
    if (!found.length && noneYet) return toast(noneYet, true);
    const line = found.find((l) => !l.ticks[stage]);
    if (!line) return toast(`Already ticked: ${found[0].name}`);
    onTick(line, stage);
    setCount((n) => n + 1);
    // Packed all the same: a by-hand check may say it fits.
    if (stage !== "back" && line.spare?.match === "different") return toast(`Ticked, but ${line.name} is another version than the robot's part.`, true);
    toast(`Ticked: ${line.name}`);
  };
  const left = atStage(lines, stage).filter((l) => !l.ticks[stage]).length;

  return (
    <Dialog open onClose={onClose} title={`Scan: ${label}`}>
      {shelf || !failed ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 text-muted tabular-nums">{left ? `${count} ticked · ${left} left` : "Everything is ticked."}</span>
            <button type="button" className="btn-primary min-h-11 shrink-0 active:scale-[0.98]" onClick={onClose}>
              Done
            </button>
          </div>
          <Scanner
            canAdd={false}
            {...(shelf ?? NONE)}
            waiting={!shelf}
            pick={{
              countOf: () => 0,
              maxOf: () => 0,
              onStep: () => {},
              one: {
                of: (item) => {
                  const found = linesOfItem(lines, item);
                  if (!found.length) return { label: "Not on the list", disabled: true };
                  return found.every((l) => l.ticks[stage]) ? { label, done: true } : { label };
                },
                run: (item) => tickFirst(linesOfItem(lines, item)),
                part: (ids) => tickFirst(lines.filter((l) => l.partId && ids.includes(l.partId))),
              },
            }}
            onCode={(code) => {
              // A product's own barcode: the item whose name or specs hold it.
              const hits = (shelf?.items ?? []).filter((i) => linesOfItem(lines, i).length && matchesSearch([i.name, ...Object.values(i.specs)].join(" "), code));
              if (hits.length === 1) tickFirst(linesOfItem(lines, hits[0]));
              else toast(hits.length ? "That code fits several items: scan the part itself." : "Nothing on this list has this code.", true);
            }}
            onPart={() => {}}
            onNew={() => {}}
            onClose={onClose}
          />
        </div>
      ) : (
        <p className="py-16 text-center text-sm text-muted">Couldn&apos;t reach the server.</p>
      )}
    </Dialog>
  );
}
