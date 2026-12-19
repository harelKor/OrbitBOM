// Naming panel → Suggest (plan/part-naming.md, Harel 2026-12-19): sorts a system's made parts into
// about 4 assembly groups (310–350), each with 3–4 sub-groups of parts that bolt or sit together
// (311–314), from what the 3D view already knows. No Onshape calls. A starting point to drag
// around: it can tell what is attached to what, not what each group is for.
//
// The graph: how strongly two parts belong together.
// - rigid: Onshape keeps them as one body (a Fastened mate, a Group, a sub-assembly with nothing
//   moving in it; viewer/motion.ts groupOf). Strongest.
// - screw: a screw or rivet goes through both (check/connections.ts screwChecks), per screw.
// - touch: their faces are within 1 mm (check/connections.ts contacts).
// - near: each part's two nearest neighbours (box centres), very weak, so a part that touches
//   nothing still lands next to what it sits by.
// - code: they already share a group or sub-group in their codes: a nudge to keep what the team had.
// Links between parts of different rigid bodies count less (a pivot arm and its base move apart).
// Then clusters are merged greedily (the pair with the most link per size first) down to the
// wanted number of groups, and the same again inside each group for the sub-groups.
import { formatCode, parseCode, type NamingDraft } from "./code";

export type SuggestPart = {
  id: string;
  name: string; // what the part is called today (its code is left out of a group's name)
  size: number; // its box's volume, m³: the biggest part leads its group
  pos: [number, number, number]; // its box's centre, m
  body?: string | null; // its rigid body (any id shared by the parts Onshape keeps together)
};
export type LinkKind = "rigid" | "screw" | "touch";
export type Link = { a: string; b: string; kind: LinkKind; n?: number };
// What the 3D view reads off the loaded model (components/naming/graph.ts).
export type SuggestGraph = { parts: Omit<SuggestPart, "name">[]; links: Link[] };

const WEIGHT: Record<LinkKind, number> = { rigid: 4, screw: 3, touch: 1 };
const NEAR = 0.08;
const SAME_GROUP = 0.6;
const SAME_SUB = 1.2;
const OTHER_BODY = 0.5;

type Graph = Map<string, Map<string, number>>;

function addEdge(g: Graph, a: string, b: string, w: number) {
  if (a === b || w <= 0) return;
  g.get(a)?.set(b, (g.get(a)!.get(b) ?? 0) + w);
  g.get(b)?.set(a, (g.get(b)!.get(a) ?? 0) + w);
}

export function buildGraph(parts: SuggestPart[], links: Link[]): Graph {
  const g: Graph = new Map(parts.map((p) => [p.id, new Map()]));
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const l of links) {
    const a = byId.get(l.a);
    const b = byId.get(l.b);
    if (!a || !b) continue;
    const apart = a.body && b.body && a.body !== b.body ? OTHER_BODY : 1;
    addEdge(g, l.a, l.b, WEIGHT[l.kind] * Math.min(l.n ?? 1, 4) * (l.kind === "rigid" ? 1 : apart));
  }
  for (const p of parts) {
    const d = (q: SuggestPart) => Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1], q.pos[2] - p.pos[2]);
    for (const q of parts.filter((q) => q.id !== p.id).sort((x, y) => d(x) - d(y)).slice(0, 2)) addEdge(g, p.id, q.id, NEAR);
    const c = parseCode(p.name);
    if (!c?.group) continue;
    for (const q of parts) {
      const o = q.id < p.id ? parseCode(q.name) : null;
      if (!o || o.system !== c.system || o.group !== c.group) continue;
      addEdge(g, p.id, q.id, c.sub && o.sub === c.sub ? SAME_SUB : SAME_GROUP);
    }
  }
  return g;
}

// Greedy agglomeration down to `k` clusters: each step merges the pair with the most link weight
// for their sizes (W / √(|A|·|B|)), so clusters stay of similar size. Unlinked clusters merge last,
// the smallest first.
export function cluster(ids: string[], g: Graph, k: number): string[][] {
  let groups = ids.map((id) => [id]);
  const weightBetween = (a: string[], b: string[]) => {
    let w = 0;
    for (const x of a) {
      const row = g.get(x);
      if (!row) continue;
      for (const y of b) w += row.get(y) ?? 0;
    }
    return w;
  };
  while (groups.length > Math.max(1, k)) {
    let best: [number, number] | null = null;
    let bestScore = 0;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const w = weightBetween(groups[i], groups[j]);
        if (w <= 0) continue;
        const score = w / Math.sqrt(groups[i].length * groups[j].length);
        if (score > bestScore) {
          bestScore = score;
          best = [i, j];
        }
      }
    }
    if (!best) {
      // Nothing links them: the two smallest go together.
      const order = groups.map((x, i) => [x.length, i] as const).sort((x, y) => x[0] - y[0]);
      best = [Math.min(order[0][1], order[1][1]), Math.max(order[0][1], order[1][1])];
    }
    const [i, j] = best;
    groups = [...groups.slice(0, i), [...groups[i], ...groups[j]], ...groups.slice(i + 1, j), ...groups.slice(j + 1)];
  }
  return groups;
}

// A cluster's parts in assembly order: the biggest first, then each next one the part most linked
// to those already placed (a plate, then what bolts to it).
export function order(ids: string[], g: Graph, size: (id: string) => number): string[] {
  if (ids.length < 2) return ids;
  const left = new Set(ids);
  const first = ids.reduce((a, b) => (size(b) > size(a) ? b : a));
  const out = [first];
  left.delete(first);
  const pull = new Map<string, number>();
  const grow = (id: string) => {
    for (const [o, w] of g.get(id) ?? []) if (left.has(o)) pull.set(o, (pull.get(o) ?? 0) + w);
  };
  grow(first);
  while (left.size) {
    let next: string | null = null;
    for (const id of left) {
      if (next === null) next = id;
      const d = (pull.get(id) ?? 0) - (pull.get(next) ?? 0);
      if (d > 1e-9 || (Math.abs(d) <= 1e-9 && size(id) > size(next))) next = id;
    }
    out.push(next!);
    left.delete(next!);
    grow(next!);
  }
  return out;
}

// How many groups for n parts (about 4 a system, Harel 2026-12-19), and sub-groups for a group's.
export const groupCount = (n: number) => (n <= 6 ? 1 : Math.max(2, Math.min(5, Math.round(n / 12))));
export const subCount = (n: number) => (n <= 3 ? 1 : Math.max(2, Math.min(4, Math.round(n / 4))));

// What a group is called at first: its biggest part's name without its code, when it has words.
function nameOf(ids: string[], byId: Map<string, SuggestPart>): string {
  const biggest = ids.reduce((a, b) => (byId.get(b)!.size > byId.get(a)!.size ? b : a));
  const name = byId.get(biggest)!.name;
  const c = parseCode(name);
  const words = (c ? name.replace(formatCode(c), "") : name).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return /\p{L}/u.test(words) ? words.slice(0, 40) : "";
}

export function suggestDraft(parts: SuggestPart[], links: Link[]): NamingDraft {
  if (!parts.length) return { loose: [], groups: [] };
  const byId = new Map(parts.map((p) => [p.id, p]));
  const g = buildGraph(parts, links);
  const size = (id: string) => byId.get(id)?.size ?? 0;
  const total = (ids: string[]) => ids.reduce((s, id) => s + size(id), 0);
  const ids = parts.map((p) => p.id);
  const k = groupCount(ids.length);
  if (k === 1) return { loose: order(ids, g, size), groups: [] };
  const groups = cluster(ids, g, k).sort((a, b) => total(b) - total(a));
  return {
    loose: [],
    groups: groups.map((members, gi) => {
      const kk = subCount(members.length);
      if (kk === 1) return { id: `g${gi + 1}`, name: nameOf(members, byId), parts: order(members, g, size), subs: [] };
      const subs = cluster(members, g, kk).sort((a, b) => total(b) - total(a));
      // A sub-group of one part stays straight in the group (310-nn).
      const single = subs.filter((s) => s.length === 1).flat();
      const real = subs.filter((s) => s.length > 1);
      return {
        id: `g${gi + 1}`,
        name: nameOf(members, byId),
        parts: order(single, g, size),
        subs: real.map((s, si) => ({ id: `g${gi + 1}s${si + 1}`, name: nameOf(s, byId), parts: order(s, g, size) })),
      };
    }),
  };
}
