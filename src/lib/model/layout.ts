// The Prototypes 3D layout (Harel, 2026-12-20): every prototype of the season shows in the entry's
// whole 3D view. The prototypes of a main assembly are designed in place, so a main is drawn as its
// Onshape assemblies put them; a prototype in no main stands alone beside the mains. The first main
// (or, with none, the first prototype) stays where Onshape puts it; the other mains follow to its
// right; the standalone prototypes go alternately right and left of them, the older ones closer,
// with a gap between each, their bottoms on the first one's floor and their middles on its line
// (Z up, X to the right as in Onshape's Front view). Pure maths, metres.

export type Box = [number, number, number, number, number, number]; // min x, y, z, max x, y, z
export type Shift = [number, number, number];

// A row-major 4×4 (Onshape's, as placements are) applied to a part's own box: the placed box.
export function placedBox(b: Box, t: number[]): Box {
  const out: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const x of [b[0], b[3]])
    for (const y of [b[1], b[4]])
      for (const z of [b[2], b[5]]) {
        const p = [t[0] * x + t[1] * y + t[2] * z + t[3], t[4] * x + t[5] * y + t[6] * z + t[7], t[8] * x + t[9] * y + t[10] * z + t[11]];
        for (const k of [0, 1, 2]) {
          out[k] = Math.min(out[k], p[k]);
          out[k + 3] = Math.max(out[k + 3], p[k]);
        }
      }
  return out;
}

export function union(a: Box | null, b: Box | null): Box | null {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[3], b[3]), Math.max(a[4], b[4]), Math.max(a[5], b[5])];
}

// Each group's box from its placements and each part's own box (by studio index and part id).
export function groupBoxes(groupCount: number, placements: { s: number; k: string; t: number[]; g?: number }[], partBox: (s: number, partId: string) => Box | null): (Box | null)[] {
  const out: (Box | null)[] = Array.from({ length: groupCount }, () => null);
  for (const p of placements) {
    const g = p.g ?? 0;
    if (g >= groupCount) continue;
    const b = partBox(p.s, p.k.slice(p.k.lastIndexOf(":") + 1));
    if (b) out[g] = union(out[g], placedBox(b, p.t));
  }
  return out;
}

// The shift of each group. `groups[g].systemIds`: the prototypes drawn by group g (one, unless two
// share an assembly); `mainOf`: a prototype's main assembly id (null: none); `mains`: the entry's
// mains in their order. Groups that can't be measured (no box) stay where they are.
export function spreadGroups(groups: { systemIds: string[] }[], boxes: (Box | null)[], mainOf: (systemId: string) => string | null, mains: string[]): (Shift | null)[] {
  // Clusters: a main's groups together, else each group alone, in group (creation) order.
  type Cluster = { groups: number[]; box: Box | null; main: string | null };
  const clusters: Cluster[] = [];
  const byMain = new Map<string, Cluster>();
  groups.forEach((gr, g) => {
    const main = gr.systemIds.map(mainOf).find((m): m is string => !!m && mains.includes(m)) ?? null;
    let c = main ? byMain.get(main) : undefined;
    if (!c) {
      c = { groups: [], box: null, main };
      clusters.push(c);
      if (main) byMain.set(main, c);
    }
    c.groups.push(g);
    c.box = union(c.box, boxes[g] ?? null);
  });
  const measured = clusters.filter((c): c is Cluster & { box: Box } => !!c.box);
  const out: (Shift | null)[] = groups.map(() => null);
  if (measured.length < 2) return out;
  const middle = measured.filter((c) => c.main).sort((a, b) => mains.indexOf(a.main!) - mains.indexOf(b.main!));
  const alone = measured.filter((c) => !c.main);
  if (!middle.length) middle.push(alone.shift()!);
  const ref = middle[0].box;
  const width = (b: Box) => b[3] - b[0];
  // A gap that reads as apart at any size: a fifth of the widest cluster, at least 20 cm.
  const gap = Math.max(0.2, 0.2 * Math.max(...measured.map((c) => width(c.box))));
  const refY = (ref[1] + ref[4]) / 2;
  const refZ = ref[2];
  const put = (c: Cluster & { box: Box }, dx: number) => {
    const b = c.box;
    const shift: Shift = [dx, refY - (b[1] + b[4]) / 2, refZ - b[2]];
    for (const g of c.groups) out[g] = c === middle[0] ? null : shift;
  };
  put(middle[0], 0);
  let right = ref[3] + gap;
  let left = ref[0] - gap;
  for (const c of middle.slice(1)) {
    put(c, right - c.box[0]);
    right += width(c.box) + gap;
  }
  alone.forEach((c, i) => {
    if (i % 2 === 0) {
      put(c, right - c.box[0]);
      right += width(c.box) + gap;
    } else {
      put(c, left - c.box[3]);
      left -= width(c.box) + gap;
    }
  });
  return out;
}

// A row-major 4×4 moved by a shift (its translation column).
export const shifted = (t: number[], s: Shift): number[] => t.map((v, i) => (i === 3 ? v + s[0] : i === 7 ? v + s[1] : i === 11 ? v + s[2] : v));
