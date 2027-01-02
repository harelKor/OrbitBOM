// What CAD changed in a step since its pictures were drawn (plan/assembly-build-map.md, Harel 2027-01-01), so
// only those steps are looked at and drawn again. Each of the step's own items is kept as it was: its shape,
// how many copies, and where they sit. Pure; read and kept by drawnSave.ts.
import { covers, copyItem } from "./copies";

// size: the part's box, mm, small to large. at: over its copies, the middle of the box and of two points
// 100 mm off it along the part's own axes (a turn in place moves those), mm.
export type DrawnPart = { sig: string | null; n: number; size: number[]; at: number[] };
export type Drawn = Record<string, DrawnPart>;
export type Change = "shape" | "moved" | "amount" | "gone";
export const CHANGE_WORDS: Record<Change, string> = { shape: "new shape", moved: "moved", amount: "another amount", gone: "not in CAD" };

export type Piece = { k: string; o?: string; t: readonly number[]; box: readonly number[] | null }; // a placement with its mesh's box, metres
const two = (n: number) => Math.round(n * 100) / 100;

export function drawnOf(items: readonly string[], pieces: readonly Piece[], sigOf: (item: string) => string | null): Drawn {
  const out: Drawn = {};
  for (const item of items) {
    const mine = pieces.filter((p) => covers(item, copyItem(p.k, p.o ?? "")));
    const box = mine[0]?.box;
    if (!box) continue; // not placed in the 3D, or its file couldn't be read: nothing to compare
    const at = Array<number>(9).fill(0);
    for (const { t, box: b } of mine) {
      if (!b) continue;
      const mid = [0, 1, 2].map((i) => (b[i] + b[i + 3]) / 2);
      [[0, 0], [0.1, 0], [0, 0.1]].forEach(([x, y], j) => {
        const p = [mid[0] + x, mid[1] + y, mid[2]];
        for (let r = 0; r < 3; r++) at[j * 3 + r] += ((t[r * 4] * p[0] + t[r * 4 + 1] * p[1] + t[r * 4 + 2] * p[2] + t[r * 4 + 3]) * 1000) / mine.length;
      });
    }
    out[item] = { sig: sigOf(item), n: mine.length, size: [0, 1, 2].map((i) => two((box[i + 3] - box[i]) * 1000)).sort((a, b) => a - b), at: at.map(two) };
  }
  return out;
}

const SAME_SIZE = 0.1; // mm
const SAME_PLACE = 1; // mm, of all its copies together: less is nothing a picture shows
const TOGETHER = 30; // mm: the whole system moved by no more than this is the same build in the same view
const shift = (a: DrawnPart, b: DrawnPart) => b.at.map((v, i) => v - a.at[i]);
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

// By step id, what changed in each; steps with nothing changed are left out. All of one system's steps at
// once: a system that moved whole in the robot changed nothing for who builds it.
export function changesOf(steps: readonly { id: string; was: Drawn; now: Drawn }[]): Map<string, { item: string; how: Change }[]> {
  const shifts = steps.flatMap(({ was, now }) => Object.entries(was).flatMap(([k, a]) => (now[k] && now[k].n === a.n ? [shift(a, now[k])] : [])));
  let whole = shifts.length ? Array.from({ length: 9 }, (_, i) => median(shifts.map((s) => s[i]))) : Array<number>(9).fill(0);
  // Most of its parts have to have gone that way, or it was those parts that moved.
  const along = shifts.filter((s) => s.every((v, i) => Math.abs(v - whole[i]) < SAME_PLACE)).length;
  if (along < 3 || along < shifts.length * 0.6 || Math.hypot(whole[0], whole[1], whole[2]) > TOGETHER) whole = whole.map(() => 0);
  const out = new Map<string, { item: string; how: Change }[]>();
  for (const { id, was, now } of steps) {
    const list = Object.entries(was).flatMap(([item, a]): { item: string; how: Change }[] => {
      const b = now[item];
      if (!b) return [{ item, how: "gone" }];
      if (b.n !== a.n) return [{ item, how: "amount" }];
      if ((a.sig && b.sig && a.sig !== b.sig) || a.size.some((v, i) => Math.abs(v - b.size[i]) > SAME_SIZE)) return [{ item, how: "shape" }];
      const far = [0, 3, 6].some((j) => Math.hypot(...[0, 1, 2].map((r) => b.at[j + r] - a.at[j + r] - whole[j + r])) * a.n > SAME_PLACE);
      return far ? [{ item, how: "moved" }] : [];
    });
    if (list.length) out.set(id, list);
  }
  return out;
}
