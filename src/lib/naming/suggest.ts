// Naming panel → Suggest (plan/part-naming.md): sorts a system's made parts into groups (310, 320…)
// and sub-groups (311, 312…) the way the team numbers them, from what the 3D view knows. No Onshape
// calls. Reworked against system 400's STEP, whose parts the team had already numbered (Harel,
// 2026-12-21; lib/naming/fixtures/system-400.json, scored in suggest.test.ts). What it showed:
// - How much surface two parts share says most: 93% of the touching area between numbered parts is
//   inside one group (72% counting touches only). Plates bolted face to face belong together; an
//   edge resting on a face hardly counts.
// - Screws hold groups to each other nearly as often as parts inside one (2 in 3 are inside), and a
//   bought part (bearing, spacer, standoff) touching two made parts ties them a little.
// - Left and right copies, mirrored across the system's middle, are always in the same sub-group.
// - The side plates every mechanism bolts to are the frame: a group with what hangs only on them
//   (standoffs, crossbars). The mechanisms are clustered without the side plates' links, which would
//   otherwise pull each into a left half and a right half.
// - Groups hold at least ~8% of the parts; most groups are one sub-group (411, 431…), split only
//   into sub-groups of 10 parts or more (421 / 422).
// It can tell what is attached to what, not what each group is for: a starting point to drag.
import { MAX_GROUPS, type NamingDraft } from "./code";

type V3 = [number, number, number];
// What the 3D view reads off the system's placed copies (lib/naming/read.ts). Copies of one part
// share `part`; `made` is false for bought parts (screws, bearings, spacers, motors), which are
// never numbered but join the made parts they touch. `body`: the rigid body Onshape's mates give
// the copy, when it shares one with other copies.
export type NamingInput = {
  copies: { part: string; name: string; made: boolean; body?: string; min: V3 | number[]; max: V3 | number[] }[];
  touches: [number, number, number][]; // copy, copy, how much surface they share (m²)
  screws: [number, number, number][]; // copy, copy, how many screws hold them together
};

const CM2 = 1e4; // m² → cm²: link weights are "cm² of shared face"
const EDGE = 0.05; // cm²: parts that only meet along an edge or at a point still count a little
const SCREW = 2; // a screw through both counts like 2 cm² of shared face
const GLUE = 0.5; // a bought part touching both: half the smaller of its two contacts
const OTHER_BODY = 0.5; // parts on two bodies a moving mate joins (a pivot arm and its base)
const RIGID = 1; // a small rigid body (an Onshape Group, Fastened mates): a nudge to keep it whole
const MIRROR = 2e-3; // m: a mirrored copy's box matches this closely
const HUB = 0.4; // a part touching this share of the others is the frame everything bolts to
const GAMMA = 0.5; // groups: lower makes fewer, bigger ones
const GAMMA_SUB = 1; // sub-groups inside a group
const MIN_GROUP = 0.08; // a group holds at least this share of the parts…
const MIN_SUB = 10; // …and a sub-group at least this many

export type Graph = Map<string, Map<string, number>>;

function addEdge(g: Graph, a: string, b: string, w: number) {
  if (a === b || !(w > 0)) return;
  g.get(a)?.set(b, (g.get(a)!.get(b) ?? 0) + w);
  g.get(b)?.set(a, (g.get(b)!.get(a) ?? 0) + w);
}

const centre = (c: NamingInput["copies"][number]): V3 => [0, 1, 2].map((k) => (c.min[k] + c.max[k]) / 2) as V3;
const dims = (c: NamingInput["copies"][number]): V3 => [0, 1, 2].map((k) => c.max[k] - c.min[k]) as V3;

// The made parts in the order their first copies come, and how many copies each has.
export function madeParts(input: NamingInput) {
  const copies = new Map<string, number>();
  for (const c of input.copies) if (c.made) copies.set(c.part, (copies.get(c.part) ?? 0) + 1);
  return { ids: [...copies.keys()], copies };
}

// How strongly two made parts belong together, in cm² of shared face. A part drawn many times
// (11 rollers on one shaft) counts per copy, so its copies don't outweigh everything they touch.
export function buildGraph(input: NamingInput): Graph {
  const { ids, copies } = madeParts(input);
  const g: Graph = new Map(ids.map((p) => [p, new Map()]));
  const C = input.copies;
  const per = (a: string, b: string) => Math.max(copies.get(a) ?? 1, copies.get(b) ?? 1);
  const apart = (i: number, j: number) => (C[i].body && C[j].body && C[i].body !== C[j].body ? OTHER_BODY : 1);
  const around: [number, number][][] = C.map(() => []);
  for (const [i, j, area] of input.touches) {
    const w = Math.max(area * CM2, EDGE);
    around[i].push([j, w]);
    around[j].push([i, w]);
    if (C[i].made && C[j].made) addEdge(g, C[i].part, C[j].part, (w * apart(i, j)) / per(C[i].part, C[j].part));
  }
  for (const [i, j, n] of input.screws) if (C[i].made && C[j].made) addEdge(g, C[i].part, C[j].part, (SCREW * n * apart(i, j)) / per(C[i].part, C[j].part));
  // Bought parts as glue: each ties the made parts it touches, shared out among them.
  C.forEach((c, i) => {
    if (c.made) return;
    const touched = new Map<string, number>();
    for (const [j, w] of around[i]) if (C[j].made) touched.set(C[j].part, (touched.get(C[j].part) ?? 0) + w);
    const list = [...touched];
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) addEdge(g, list[x][0], list[y][0], (GLUE * Math.min(list[x][1], list[y][1])) / (list.length - 1));
  });
  // A small rigid body (not the one most of the system is fastened into).
  const bodies = new Map<string, Set<string>>();
  for (const c of C) if (c.made && c.body) bodies.set(c.body, (bodies.get(c.body) ?? new Set()).add(c.part));
  for (const set of bodies.values()) {
    const list = [...set];
    if (list.length < 2 || list.length > 0.3 * ids.length) continue;
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) addEdge(g, list[x], list[y], RIGID / (list.length - 1));
  }
  // A part touching nothing made: a faint tie to the two it sits nearest, so it lands by them.
  const boxOf = new Map<string, NamingInput["copies"][number]>();
  for (const c of C) if (c.made && !boxOf.has(c.part)) boxOf.set(c.part, c);
  const gap = (a: NamingInput["copies"][number], b: NamingInput["copies"][number]) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k])));
  for (const p of ids) {
    if (g.get(p)!.size) continue;
    const me = boxOf.get(p)!;
    for (const q of ids.filter((q) => q !== p).sort((x, y) => gap(me, boxOf.get(x)!) - gap(me, boxOf.get(y)!)).slice(0, 2)) addEdge(g, p, q, EDGE);
  }
  return g;
}

// Left and right copies: two made parts with the same box, mirrored across the plane most such
// pairs share (the system's middle). Each part's twin.
export function mirrorTwins(input: NamingInput): Map<string, string> {
  const made = input.copies.filter((c) => c.made);
  const near = (a: number, b: number) => Math.abs(a - b) < MIRROR;
  let best: { pairs: [string, string][]; n: number } = { pairs: [], n: 0 };
  for (let axis = 0; axis < 3; axis++) {
    const found: { a: string; b: string; mid: number }[] = [];
    for (let x = 0; x < made.length; x++) {
      const A = made[x];
      const da = dims(A);
      const ca = centre(A);
      for (let y = x + 1; y < made.length; y++) {
        const B = made[y];
        if (A.part === B.part) continue;
        const db = dims(B);
        const cb = centre(B);
        if (!(near(da[0], db[0]) && near(da[1], db[1]) && near(da[2], db[2]))) continue;
        if (![0, 1, 2].every((k) => k === axis || near(ca[k], cb[k])) || Math.abs(ca[axis] - cb[axis]) < 5 * MIRROR) continue;
        found.push({ a: A.part, b: B.part, mid: (ca[axis] + cb[axis]) / 2 });
      }
    }
    // The plane: the middle most pairs agree on.
    const bins = new Map<number, number>();
    for (const f of found) bins.set(Math.round(f.mid / MIRROR), (bins.get(Math.round(f.mid / MIRROR)) ?? 0) + 1);
    const top = [...bins].sort((p, q) => q[1] - p[1])[0];
    if (!top) continue;
    const pairs = found.filter((f) => Math.abs(f.mid - top[0] * MIRROR) <= MIRROR).map((f) => [f.a, f.b] as [string, string]);
    if (pairs.length > best.n) best = { pairs, n: pairs.length };
  }
  const twin = new Map<string, string>();
  for (const [a, b] of best.pairs) if (!twin.has(a) && !twin.has(b)) twin.set(a, b).set(b, a);
  return twin;
}

// Louvain clustering (modularity, with `gamma` its resolution) of `nodes`, on their links among
// themselves: each node's cluster id.
export function louvain(g: Graph, gamma: number, nodes: string[]): Map<string, string> {
  const inside = new Set(nodes);
  let graph: Graph = new Map(nodes.map((n) => [n, new Map([...(g.get(n) ?? [])].filter(([o]) => inside.has(o)))]));
  let members = new Map(nodes.map((n) => [n, [n]]));
  for (let level = 0; level < 20; level++) {
    const ns = [...graph.keys()];
    const k = new Map(ns.map((n) => [n, [...graph.get(n)!.values()].reduce((s, w) => s + w, 0)]));
    const m2 = [...k.values()].reduce((s, x) => s + x, 0) || 1;
    const of = new Map(ns.map((n) => [n, n]));
    const total = new Map(k);
    let changed = false;
    for (let pass = 0, moved = true; moved && pass < 50; pass++) {
      moved = false;
      for (const n of ns) {
        const was = of.get(n)!;
        const kn = k.get(n)!;
        const links = new Map<string, number>();
        for (const [o, w] of graph.get(n)!) if (o !== n) links.set(of.get(o)!, (links.get(of.get(o)!) ?? 0) + w);
        total.set(was, total.get(was)! - kn);
        let to = was;
        let gain = (links.get(was) ?? 0) - (gamma * total.get(was)! * kn) / m2;
        for (const [c, w] of links) {
          const gc = w - (gamma * total.get(c)! * kn) / m2;
          if (gc > gain + 1e-12) {
            gain = gc;
            to = c;
          }
        }
        total.set(to, total.get(to)! + kn);
        if (to !== was) {
          of.set(n, to);
          moved = changed = true;
        }
      }
    }
    if (!changed) break;
    // Each cluster becomes one node, its inside links a loop on itself.
    const next: Graph = new Map();
    const nextMembers = new Map<string, string[]>();
    for (const n of ns) {
      const c = of.get(n)!;
      if (!next.has(c)) next.set(c, new Map());
      nextMembers.set(c, [...(nextMembers.get(c) ?? []), ...members.get(n)!]);
      for (const [o, w] of graph.get(n)!) next.get(c)!.set(of.get(o)!, (next.get(c)!.get(of.get(o)!) ?? 0) + w);
    }
    graph = next;
    members = nextMembers;
  }
  const out = new Map<string, string>();
  for (const [c, ms] of members) for (const n of ms) out.set(n, c);
  return out;
}

// A cluster's parts in assembly order: the biggest first, then each next one the part most linked
// to those already placed (a plate, then what bolts to it); a mirrored twin right after its pair.
export function order(ids: string[], g: Graph, size: (id: string) => number, twin = new Map<string, string>()): string[] {
  if (ids.length < 2) return ids;
  const left = new Set(ids);
  const out: string[] = [];
  const pull = new Map<string, number>();
  const place = (id: string) => {
    out.push(id);
    left.delete(id);
    for (const [o, w] of g.get(id) ?? []) if (left.has(o)) pull.set(o, (pull.get(o) ?? 0) + w);
  };
  const first = ids.reduce((a, b) => (size(b) > size(a) ? b : a));
  place(first);
  if (left.has(twin.get(first) ?? "")) place(twin.get(first)!);
  while (left.size) {
    let next: string | null = null;
    for (const id of left) {
      if (next === null) next = id;
      const d = (pull.get(id) ?? 0) - (pull.get(next) ?? 0);
      if (d > 1e-9 || (Math.abs(d) <= 1e-9 && size(id) > size(next))) next = id;
    }
    place(next!);
    const t = twin.get(next!);
    if (t && left.has(t)) place(t);
  }
  return out;
}

export function suggestDraft(input: NamingInput): NamingDraft {
  const { ids } = madeParts(input);
  if (!ids.length) return { loose: [], groups: [] };
  const g = buildGraph(input);
  const twin = mirrorTwins(input);
  const sizes = new Map<string, number>();
  for (const c of input.copies) if (c.made) sizes.set(c.part, Math.max(sizes.get(c.part) ?? 0, dims(c).reduce((v, x) => v * x, 1)));
  const size = (id: string) => sizes.get(id) ?? 0;

  // Twins are one node: they always land together.
  const node = new Map(ids.map((p) => [p, p]));
  for (const [a, b] of twin) if (a < b) node.set(b, a);
  const h: Graph = new Map();
  for (const p of ids) if (node.get(p) === p) h.set(p, new Map());
  for (const [a, row] of g) for (const [b, w] of row) if (a < b) addEdge(h, node.get(a)!, node.get(b)!, w);
  const nodes = [...h.keys()];
  const partsIn = (ns: string[]) => {
    const set = new Set(ns);
    return ids.filter((p) => set.has(node.get(p)!));
  };
  const count = (ns: string[]) => partsIn(ns).length;
  const tie = (a: string[], b: string[]) => {
    const bs = new Set(b);
    let w = 0;
    for (const x of a) for (const [y, v] of h.get(x) ?? []) if (bs.has(y)) w += v;
    return w;
  };

  // The frame: the part (with its twin) touching a big share of the others, when there is one.
  const hubs = nodes.length >= 8 ? nodes.filter((n) => (h.get(n)?.size ?? 0) >= Math.max(6, HUB * nodes.length)) : [];
  const rest = nodes.filter((n) => !hubs.includes(n));
  const of = louvain(h, GAMMA, rest);
  const clusters = new Map<string, string[]>();
  for (const n of rest) clusters.set(of.get(n)!, [...(clusters.get(of.get(n)!) ?? []), n]);
  const frame = [...hubs];
  let groups: string[][] = [];
  for (const c of clusters.values()) {
    // Hangs on the frame more than it holds together (standoffs between the side plates).
    if (hubs.length && tie(c, hubs) > tie(c, c) / 2) frame.push(...c);
    else groups.push(c);
  }
  if (frame.length) groups.unshift(frame);
  const isFrame = (c: string[]) => !!hubs.length && c.includes(hubs[0]);
  // The smallest list that `small` picks joins the one it's most tied to, until none is picked. The
  // frame never goes into another group.
  const merge = (list: string[][], small: (c: string[], all: string[][]) => boolean) => {
    for (;;) {
      const i = list.map((c, j) => [count(c), j] as const).filter(([, j]) => !isFrame(list[j]) && small(list[j], list)).sort((a, b) => a[0] - b[0])[0]?.[1];
      if (i === undefined || list.length < 2) return list;
      let to = -1;
      let most = -1;
      list.forEach((d, j) => {
        if (j === i) return;
        const w = tie(list[i], d);
        if (w > most) {
          most = w;
          to = j;
        }
      });
      list[to] = [...list[to], ...list[i]];
      list = list.filter((_, j) => j !== i);
    }
  };
  const minGroup = Math.max(3, Math.round(MIN_GROUP * ids.length));
  // Small groups join the one they're most tied to; never more groups than the code has digits for.
  groups = merge(groups, (c, all) => count(c) < minGroup || all.length > MAX_GROUPS);
  // The frame first, then the biggest groups.
  const bulk = (ns: string[]) => partsIn(ns).reduce((s, p) => s + size(p), 0);
  groups.sort((a, b) => (isFrame(a) ? -1 : isFrame(b) ? 1 : count(b) - count(a) || bulk(b) - bulk(a)));

  return {
    loose: [],
    groups: groups.map((ns, gi) => {
      const within = louvain(h, GAMMA_SUB, ns);
      const subMap = new Map<string, string[]>();
      for (const n of ns) subMap.set(within.get(n)!, [...(subMap.get(within.get(n)!) ?? []), n]);
      const subs = merge([...subMap.values()], (c, all) => count(c) < MIN_SUB || all.length > MAX_GROUPS).sort((a, b) => count(b) - count(a) || bulk(b) - bulk(a));
      // Every part in a sub-group, as the team numbers them (411-01, not 410-01).
      return { id: `g${gi + 1}`, parts: [], subs: subs.slice(0, MAX_GROUPS).map((s, si) => ({ id: `g${gi + 1}s${si + 1}`, parts: order(partsIn(s), g, size, twin) })) };
    }),
  };
}
