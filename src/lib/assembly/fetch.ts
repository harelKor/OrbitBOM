// "Fetch for the next steps" (Harel, 2026-12-29): what the steps that can be built now take, by the place it
// waits in, so it's one walk to the drawers. Pure, over ready.ts; the window is components/assembly/FetchWindow.tsx.
import { placeIndex, spotRect, spotsOf, zoneOf, type Place as ShopPlace } from "@/lib/inventory/places";
import type { AssemblyData, AssemblyPart } from "@/lib/data/assembly";
import type { NowStep, Readiness } from "./ready";
import { isIn, kitKey, kitTick, stepRows } from "./stepRows";
import type { Book } from "./view";

export type Tick = { key: string; id: string }; // the list it is in (kitKey) and its name there
export type FetchLine = {
  id: string;
  part: AssemblyPart;
  copies: number; // to take, over all of the steps
  place: string | null;
  sent: boolean; // its copies were sent to assembly: they are on its table
  ticks: Tick[]; // one a step that takes it; ticking the line ticks them all
};

export function fetchLines(book: Book, data: AssemblyData, ready: Readiness, steps: readonly NowStep[]): FetchLine[] {
  const out = new Map<string, FetchLine>();
  for (const { step, more } of steps) {
    for (const r of stepRows(book, data, ready, step, false)) {
      const need = r.needs[0];
      if (!need || r.waits || isIn(r)) continue;
      // A built step CAD asked more of: only those, under a tick of their own.
      const copies = r.needs.reduce((n, x) => n + (more ? x.more : x.copies - x.inRobot), 0);
      if (copies <= 0) continue;
      const { stock } = need.part;
      // One bought item is one line, whichever system's part it is: it waits in one drawer. One that isn't
      // linked to an item goes by its name.
      const id = [stock.item ?? (r.cots ? r.name.trim().toLowerCase() : r.id), stock.place, stock.sent].join("|");
      const line = out.get(id) ?? { id, part: r, copies: 0, place: stock.place, sent: stock.sent, ticks: [] };
      line.copies += copies;
      line.ticks.push({ key: kitKey(step), id: more ? `${r.id}:+${copies}` : kitTick(r) });
      out.set(id, line);
    }
  }
  return [...out.values()];
}

// `kind`: a drawer or zone of the shop, the assembly table, or nowhere written.
export type FetchStop = { key: string; kind: "place" | "table" | "none"; place: ShopPlace | null; zone: ShopPlace | null; lines: FetchLine[] };

// The stops of the walk: zone by zone, each zone's drawers in their order, then what no place is written for.
export function fetchStops(lines: readonly FetchLine[], places: readonly ShopPlace[]): FetchStop[] {
  const byId = placeIndex([...places]);
  const zones = places.filter((p) => !p.parentId);
  const order = new Map(zones.flatMap((z) => [z, ...spotsOf(z.id, [...places])]).map((p, i) => [p.id, i]));
  const out = new Map<string, FetchStop>();
  for (const l of lines) {
    const place = l.sent ? null : (byId.get(l.place ?? "") ?? null);
    const kind = l.sent ? "table" : place ? "place" : "none";
    const key = place?.id ?? kind;
    const stop = out.get(key) ?? { key, kind, place, zone: (place && zoneOf(place.id, byId)) ?? null, lines: [] };
    stop.lines.push(l);
    out.set(key, stop);
  }
  const at = (s: FetchStop) => (s.place ? (order.get(s.place.id) ?? places.length) : places.length + (s.kind === "table" ? 1 : 2));
  return [...out.values()].sort((a, b) => at(a) - at(b));
}

// The part of a zone's picture to show for a drawer in it: near enough to know it by what is round it.
// All in shares of the picture: the window's left, top, width and height. `box`: the window's width / height.
export function cropRound(spot: ShopPlace, zone: ShopPlace, box: number) {
  const aspect = zone.imageW && zone.imageH ? zone.imageW / zone.imageH : 16 / 10;
  const r = spotRect(spot, zone);
  const w = Math.min(1, box / aspect, Math.max(r.w * 3, (r.h * 1.6 * box) / aspect, 0.3 * Math.min(1, 1.6 / aspect)));
  const h = (w * aspect) / box;
  const from = (at: number, size: number) => Math.min(Math.max(at - size / 2, 0), 1 - size);
  return { x: from(r.x, w), y: from(r.y, h), w, h, spot: r };
}
