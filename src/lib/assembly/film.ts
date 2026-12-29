// A step's pictures as one short film (Harel, 2026-12-26: "make the animations ... better like in the
// video"; 2026-12-29: "new parts should move smoothly out of that step's parts list and into place"):
// the parts wait in the step's parts tray under the picture, each one flies out of its tile into the 3D
// and goes in, screws one by one with the hex key turning them, and the camera flies from the whole view
// in to where it happens. Here is what moves together and when, in seconds. Pure; drawn by
// components/viewer/shots.ts, the flight out of the tray by components/assembly/Tray.tsx.
import { itemKey } from "./copies";
import type { Scene, V3 } from "./guide";

export type Kind = "screw" | "nut" | "other";
// Copies that move as one.
export type Track = { keys: string[]; path: V3[]; kind: Kind; start: number; end: number };
// `fly`: out of its tile in the tray to where its way in begins; `go`: along that way, into place.
export type Take = Track & { fly: [number, number]; go: [number, number] };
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

// About a quarter quicker than the first films (Harel, 2026-12-29: "speed up the animations a little").
const OPEN = 0.55; // the whole view, to see where things go
export const FLY = 0.6;
const EACH = { screw: 0.7, nut: 0.7, other: 0.75 };
export const HOP = 0.16; // the hex key on its way to the next screw
const MOST_MOVE = 4; // seconds one move's copies take together
const BETWEEN = 0.25; // after one move's parts are in, before the next one's

// `turn`: the build is turned over first; the camera takes TURN to swing round before anything moves.
export const TURN = 1.4;
export function filmOf(tracks: readonly Track[], turn = false): Film {
  const takes: Take[] = [];
  const first = turn ? TURN : 0;
  let t = first + OPEN + FLY;
  // Moves with the same start play side by side, the others one after the other.
  const starts = [...new Set(tracks.map((x) => x.start))].sort((a, b) => a - b);
  for (const s of starts) {
    const moves = new Map<V3[], Track[]>();
    for (const x of tracks) if (x.start === s) moves.set(x.path, [...(moves.get(x.path) ?? []), x]);
    let end = t;
    for (const list of moves.values()) {
      const each = Math.min(EACH[list[0].kind], Math.max(0.25, MOST_MOVE / list.length));
      // One hex key: a screw starts once the one before it is in and the key is over. Other parts overlap.
      const gap = list[0].kind === "other" ? each * 0.55 : each + HOP;
      list.forEach((x, i) => {
        const at = t + i * gap;
        takes.push({ ...x, fly: [Math.max(first + OPEN * 0.6, at - FLY), at], go: [at, at + each] });
        end = Math.max(end, at + each);
      });
    }
    t = end + BETWEEN;
  }
  return { takes, aim: takes.length ? [first + OPEN * 0.75, first + OPEN + FLY] : [first, first + 0.7], long: takes.length ? t + 0.2 : first + 0.8 };
}

export const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const span = (t: number, [a, b]: readonly [number, number]) => ease((t - a) / Math.max(1e-6, b - a));

// Seconds a picture stays after its film, so its sentence can be read before the next one starts.
export const readingTime = (text: string, long: number) => Math.max(1.1, text.split(/\s+/).filter(Boolean).length * 0.28 - long);
