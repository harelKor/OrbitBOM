"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { FindButton } from "@/components/map/FindButton";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { Segmented } from "@/components/ui/Segmented";
import { cropRound, fetchLines, fetchStops, type FetchLine, type FetchStop } from "@/lib/assembly/fetch";
import type { NowStep, Readiness } from "@/lib/assembly/ready";
import type { Book } from "@/lib/assembly/view";
import type { AssemblyData } from "@/lib/data/assembly";
import { placeWord, type Place as ShopPlace } from "@/lib/inventory/places";
import { Thumb } from "./PartSearch";
import { useManyTicks } from "./useTicks";

// One walk to the drawers for the steps that come next (Harel, 2026-12-29): the parts by where they wait.
// Its ticks are those of the steps' own parts trays, both ways. The rules are in lib/assembly/fetch.ts.
type Props = { book: Book; data: AssemblyData; ready: Readiness; first: NowStep[]; all: NowStep[] }; // first: one a bench; all: everything that can be built

const keysOf = (lines: readonly FetchLine[]) => [...new Set(lines.flatMap((l) => l.ticks.map((t) => t.key)))];

export function FetchButton(p: Props) {
  const [open, setOpen] = useState(false);
  // The lists themselves are worked out only once it's open.
  const any = p.all.some((x) => x.more || p.ready.step(x.step).needs.some((n) => !n.short && n.copies > n.inRobot));
  if (!any && !open) return null;
  return (
    <>
      <button type="button" className="btn h-11 w-full justify-center sm:w-auto sm:px-4" onClick={() => setOpen(true)}>
        <Icon name="box" className="h-4 w-4" /> <span>Fetch for the next steps</span>
      </button>
      {open && <FetchWindow {...p} onClose={() => setOpen(false)} />}
    </>
  );
}

function FetchWindow({ book, data, ready, first, all, onClose }: Props & { onClose: () => void }) {
  const [wide, setWide] = useState<"next" | "all">("next");
  const near = useMemo(() => fetchLines(book, data, ready, first), [book, data, ready, first]);
  const far = useMemo(() => fetchLines(book, data, ready, all), [book, data, ready, all]);
  const more = far.some((l) => near.find((x) => x.id === l.id)?.copies !== l.copies);
  const lines = wide === "all" ? far : near;
  const [places, setPlaces] = useState<ShopPlace[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    fetch("/api/places")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((a: { places: ShopPlace[] }) => !gone && setPlaces(a.places))
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, []);
  const stops = useMemo(() => (places ? fetchStops(lines, places) : []), [lines, places]);
  const keys = useMemo(() => keysOf(lines), [lines]);
  const [has, set] = useManyTicks(keys);
  const taken = (l: FetchLine) => l.ticks.every(has);
  const count = lines.filter(taken).length;
  const list = (ls: FetchLine[]) => (
    <ul className="divide-y divide-line">
      {ls.map((l) => (
        <Line key={l.id} line={l} on={taken(l)} onPress={() => set(l.ticks, !taken(l))} />
      ))}
    </ul>
  );
  return (
    <Dialog open onClose={onClose} sheet width="w-[min(40rem,calc(100vw-1rem))]" title="Fetch for the next steps">
      <div className="space-y-3">
        {more && (
          <Segmented
            label="How far ahead"
            value={wide}
            onChange={setWide}
            options={[
              { value: "next", label: "Next steps" },
              { value: "all", label: "All that can be built" },
            ]}
          />
        )}
        {lines.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${(count / lines.length) * 100}%` }} />
            </div>
            <span className="text-sm font-bold tabular-nums">{`${count}/${lines.length}`}</span>
          </div>
        )}
        {failed && <Notice tone="warning">Couldn&apos;t load where things are. Check the connection.</Notice>}
        {failed ? (
          <section className="rounded-xl border border-line px-2">{list(lines)}</section>
        ) : !places ? (
          <div className="h-64 animate-pulse rounded-xl bg-raised" />
        ) : (
          stops.map((s) => (
            <section key={s.key} className="overflow-hidden rounded-xl border border-line">
              <StopHead stop={s} places={places} />
              <div className="px-2">{list(s.lines)}</div>
            </section>
          ))
        )}
      </div>
    </Dialog>
  );
}

const BOX = 3; // the picture's width over its height

function StopHead({ stop, places }: { stop: FetchStop; places: ShopPlace[] }) {
  const { place, zone, kind } = stop;
  const url = zone?.imageUrl;
  return (
    <header className="border-b border-line bg-raised/60">
      {place && zone && url && <Picture place={place} zone={zone} url={url} />}
      <div className="flex min-h-11 items-center gap-2 px-3 py-1">
        <h3 className="min-w-0 flex-1 truncate font-semibold">
          {kind === "table" ? "On the assembly table" : kind === "none" ? "No place written" : url ? placeWord(place!) : <span translate="no">{place!.name}</span>}
        </h3>
        {/* A place that is on no picture and no floor plan has nothing to fly to. */}
        {place && (url || zone?.outline) && <FindButton places={places} placeId={place.id} />}
      </div>
    </header>
  );
}

// The zone's own picture, near the drawer, with a ring round it.
function Picture({ place, zone, url }: { place: ShopPlace; zone: ShopPlace; url: string }) {
  const spot = place.id !== zone.id;
  const c = cropRound(spot ? place : { ...place, spotX: 0.5, spotY: 0.5, spotW: 1 }, zone, BOX);
  const pc = (n: number) => `${n * 100}%`;
  const [gone, setGone] = useState(false);
  if (gone) return null; // no connection to the pictures: the map still flies there
  return (
    <div className="relative w-full overflow-hidden bg-ink" style={{ aspectRatio: BOX }}>
      <div className="absolute" style={{ width: pc(1 / c.w), height: pc(1 / c.h), left: pc(-c.x / c.w), top: pc(-c.y / c.h) }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
        <img src={url} alt="" className="h-full w-full" onError={() => setGone(true)} />
        {spot && (
          <span
            className="absolute rounded-md border-[3px] border-accent shadow-[0_0_0_2px_#fff,0_0_0_200rem_rgb(0_0_0/0.35)]"
            style={{ left: pc(c.spot.x - c.spot.w / 2), top: pc(c.spot.y - c.spot.h / 2), width: pc(c.spot.w), height: pc(c.spot.h) }}
          />
        )}
      </div>
    </div>
  );
}

// The whole row is the tick: gloves on (Harel, 2026-12-29).
function Line({ line, on, onPress }: { line: FetchLine; on: boolean; onPress: () => void }) {
  return (
    <li>
      <button type="button" role="checkbox" aria-checked={on} onClick={onPress} className="press flex min-h-14 w-full items-center gap-3 px-1 py-1.5 text-left active:scale-[0.98]">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 transition-colors ${on ? "border-emerald-600 bg-emerald-600 text-white" : "border-line-strong bg-surface"}`}>{on && <Icon name="check" className="h-6 w-6 animate-pop" />}</span>
        <Thumb url={line.part.thumbUrl} />
        <span translate="no" className={`line-clamp-2 min-w-0 flex-1 text-[0.9375rem] leading-tight ${on ? "text-muted" : "font-medium"}`}>{line.part.name}</span>
        <span className={`shrink-0 text-xl font-bold tabular-nums ${on ? "text-muted" : ""}`}>×{line.copies}</span>
      </button>
    </li>
  );
}
