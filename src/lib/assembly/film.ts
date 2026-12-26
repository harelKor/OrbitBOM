// A step's pictures as one short film (Harel, 2026-12-26: "make the animations ... better like in the
// video"): the parts wait on the bench, each one lifts off, turns and goes in, screws one by one with the
// hex key turning them, and the camera flies from the whole view in to where it happens. Here is what
// moves together and when, in seconds. Pure; drawn by components/viewer/shots.ts.
import { itemKey } from "./copies";
import type { Scene, V3 } from "./guide";

export type Kind = "screw" | "nut" | "other";
// Copies that move as one.
export type Track = { keys: string[]; path: V3[]; kind: Kind; start: number; end: number };
// `lift`: off the bench to where its way in begins; `go`: along that way, into place.
export type Take = Track & { lift: [number, number]; go: [number, number] };
export type Film = {
  takes: Take[];
  aim: [number, number]; // the camera flies from the whole view to the picture's own
  long: number;
};

const MOST_ALONE = 24; // more copies than this in one move (a whole sub-assembly) go in together

// What of a picture's movement goes in by itself: the copies of one part, or screws and nuts, one after the
// other in the order given; different parts moved by one line go together, as whoever wrote it moved them.
export function tracksOf(moves: Scene["moves"], kindOf: (key: string) => Kind): Track[] {
  return moves.flatMap((m): Track[] => {
    const kinds = m.keys.map(kindOf);
    const alone = m.keys.length <= MOST_ALONE && (new Set(m.keys.map(itemKey)).size === 1 || kinds.every((k) => k !== "other"));
    const one = { path: m.path, start: m.start, end: m.end };
    return alone ? m.keys.map((k, i) => ({ keys: [k], kind: kinds[i], ...one })) : [{ keys: m.keys, kind: "other" as const, ...one }];
  });
}

const OPEN = 0.9; // the whole view, to see what is on the bench
const LIFT = 0.8;
const EACH = { screw: 0.95, nut: 0.95, other: 1 };
export const HOP = 0.22; // the hex key on its way to the next screw
const MOST_MOVE = 5; // seconds one move's copies take together

export function filmOf(tracks: readonly Track[]): Film {
  const takes: Take[] = [];
  let t = OPEN + LIFT;
  // Moves with the same start play side by side, the others one after the other.
  const starts = [...new Set(tracks.map((x) => x.start))].sort((a, b) => a - b);
  for (const s of starts) {
    const moves = new Map<V3[], Track[]>();
    for (const x of tracks) if (x.start === s) moves.set(x.path, [...(moves.get(x.path) ?? []), x]);
    let end = t;
    for (const list of moves.values()) {
      const each = Math.min(EACH[list[0].kind], Math.max(0.3, MOST_MOVE / list.length));
      // One hex key: a screw starts once the one before it is in and the key is over. Other parts overlap.
      const gap = list[0].kind === "other" ? each * 0.55 : each + HOP;
      list.forEach((x, i) => {
        const at = t + i * gap;
        takes.push({ ...x, lift: [Math.max(OPEN * 0.6, at - LIFT), at], go: [at, at + each] });
        end = Math.max(end, at + each);
      });
    }
    t = end + 0.35;
  }
  return { takes, aim: takes.length ? [OPEN * 0.75, OPEN + LIFT] : [0, 0.9], long: takes.length ? t + 0.25 : 1 };
}

export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const span = (t: number, [a, b]: readonly [number, number]) => ease((t - a) / Math.max(1e-6, b - a));

// Seconds a picture stays after its film, so its sentence can be read before the next one starts.
export const readingTime = (text: string, long: number) => Math.max(1.3, text.split(/\s+/).filter(Boolean).length * 0.33 - long);

// ---------- On the bench ----------

export type Lay = { id: number; w: number; d: number };
// Where each thing lies: rows across (x) going away from the build (y), the big ones first. Same units as given.
export function layOut(things: readonly Lay[], wide: number): { at: Map<number, [number, number]>; w: number; d: number } {
  const at = new Map<number, [number, number]>();
  const biggest = Math.max(0, ...things.map((t) => Math.max(t.w, t.d)));
  const gap = Math.max(0.006, biggest * 0.12);
  const room = Math.max(wide, ...things.map((t) => t.w), Math.sqrt(things.reduce((n, t) => n + (t.w + gap) * (t.d + gap), 0)) * 1.5);
  const rows: { list: Lay[]; w: number; d: number }[] = [];
  for (const t of [...things].sort((a, b) => b.w * b.d - a.w * a.d || a.id - b.id)) {
    let row = rows.at(-1);
    if (!row || row.w + t.w > room) rows.push((row = { list: [], w: 0, d: 0 }));
    row.list.push(t);
    row.w += t.w + gap;
    row.d = Math.max(row.d, t.d);
  }
  let y = 0;
  for (const r of rows) {
    let x = -(r.w - gap) / 2;
    for (const t of r.list) {
      at.set(t.id, [x + t.w / 2, y + r.d / 2]);
      x += t.w + gap;
    }
    y += r.d + gap;
  }
  return { at, w: Math.max(0, ...rows.map((r) => r.w - gap)), d: Math.max(0, y - gap) };
}
