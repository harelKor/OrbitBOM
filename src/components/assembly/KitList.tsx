"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { FindButton } from "@/components/map/FindButton";
import { Checkbox } from "@/components/ui/Checkbox";
import { placeKey } from "@/lib/assembly/groups";
import type { Need, Readiness, Target } from "@/lib/assembly/ready";
import { stepTitle, type Book } from "@/lib/assembly/view";
import { Thumb } from "./PartSearch";
import { PartRow } from "./MissingWindow";

// The parts of a step, a sub-assembly or a system to bring to the bench, drawer by drawer (the map
// icon shows which: the map never shows place names). What's in the robot already is left out. Ticks
// are this phone's own, for walking round the shop once.
export function KitList({ robotId, book, ready, target, onClose }: { robotId: string; book: Book; ready: Readiness; target: Target; onClose: () => void }) {
  const place = "place" in target ? target.place : null;
  const name = "step" in target ? stepTitle(book, target.step) : place?.sub && place.systemId ? book.subName(place.systemId, place.sub) : place?.systemId ? book.systemName(place.systemId) : "";
  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      title={
        <>
          <span>Kit list</span>{" "}
          <span translate="no" className="font-normal text-muted">
            {name}
          </span>
        </>
      }
    >
      <KitBody robotId={robotId} book={book} ready={ready} target={target} />
    </Dialog>
  );
}

// The list itself: also on Build mode's first screen.
export function KitBody({ robotId, book, ready, target }: { robotId: string; book: Book; ready: Readiness; target: Target }) {
  const kit = ready.kit(target);
  const key = `kit:${robotId}:${"step" in target ? target.step.id : placeKey(target.place)}`;
  const [ticked, setTicked] = useState(() => read(key));
  // The count is part of the tick: when more are needed than were taken, it asks again.
  const idOf = (n: Need) => `${n.part.id}:${n.here - n.inRobot}`;
  const save = (next: Set<string>) => {
    setTicked(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // No storage (private window): the ticks last until the window closes.
    }
  };
  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (!next.delete(id)) next.add(id);
    save(next);
  };
  const places = new Map<string | null, Need[]>();
  for (const n of kit.collect) places.set(n.part.stock.place, [...(places.get(n.part.stock.place) ?? []), n]);
  const groups = [...places].sort(([a], [b]) => Number(a === null) - Number(b === null));
  const taken = kit.collect.filter((n) => ticked.has(idOf(n))).length;
  return (
    <div className="space-y-5">
      {kit.collect.length > 0 && (
        <section>
          <div className="mb-2 flex items-center gap-2">
            <h3 className="font-semibold">Collect</h3>
            <span className="text-sm text-muted tabular-nums">{`${taken}/${kit.collect.length}`}</span>
            <span className="flex-1" />
            {taken > 0 && (
              <button className="btn h-9 px-3 text-sm" onClick={() => save(new Set())}>
                Clear ticks
              </button>
            )}
          </div>
          <div className="space-y-3">
            {groups.map(([id, needs], i) => (
              <div key={id ?? "none"} className="rounded-lg border border-line px-2.5 py-1.5">
                <div className="flex min-h-8 items-center gap-1 text-xs font-semibold text-muted">
                  <span>{id ? `Place ${i + 1}` : "No place set"}</span>
                  <FindButton placeId={id} />
                </div>
                <ul>
                  {needs.map((n) => (
                    <li key={n.part.id}>
                      <Checkbox checked={ticked.has(idOf(n))} onChange={() => toggle(idOf(n))} label={n.part.name}>
                        <Thumb url={n.part.thumbUrl} small />
                        <span translate="no" className={`text-[0.9375rem] ${ticked.has(idOf(n)) ? "text-subtle line-through" : ""}`}>
                          {n.part.name}
                        </span>
                        <span className="shrink-0 font-semibold text-fg-2 tabular-nums">×{n.here - n.inRobot}</span>
                      </Checkbox>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
      {kit.sent.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">Already at assembly</h3>
          <ul className="space-y-1">
            {kit.sent.map((n) => (
              <li key={n.part.id} className="flex items-center gap-2 text-[0.9375rem]">
                <Thumb url={n.part.thumbUrl} small />
                <span translate="no" className="min-w-0 flex-1 truncate">
                  {n.part.name}
                </span>
                <span className="shrink-0 text-xs font-semibold text-fg-2 tabular-nums">×{n.here - n.inRobot}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {kit.missing.length > 0 && (
        <section>
          <h3 className="mb-1 font-semibold">Not here yet</h3>
          <ul>
            {kit.missing.map((n) => (
              <PartRow key={n.part.id} need={n} book={book} at={null} where />
            ))}
          </ul>
        </section>
      )}
      {!kit.collect.length && !kit.sent.length && !kit.missing.length && <p className="text-sm text-muted">Nothing left to collect here.</p>}
    </div>
  );
}

function read(key: string): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
