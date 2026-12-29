import * as THREE from "three";
import type { MeshBVH } from "three-mesh-bvh";
import { accessChecks } from "@/lib/check/access";
import { beltAndPulley } from "@/lib/check/clash";
import { contacts, isConnector, screwOf, worldBoxes, type Inst } from "@/lib/check/connections";
import { axisOf, cylinders, worldCyl } from "@/lib/check/features";
import type { V3 } from "./guide";

// Whether a robot can be built the way its steps say (plan/assembly-steps.md): every part in one
// step, nothing in the way of a part going in, room for the tool on each screw, and nothing left
// hanging in the air. Reads the kept 3D model; no Onshape calls. Pure, run by `npm run cad -- steps`
// for the steps Claude drafts. Model space, metres; paths in mm as the pictures keep them.

// One step in build order. Copies are places in the list of placed copies. `column`: the place it is
// built in; only the copies of its column are there when it is built.
export type BuildStep = { name: string; column: string; adds: number[]; moves: { copies: number[]; path: V3[] }[] };
export type StepIssue = { step: string | null; kind: "forgotten" | "twice" | "blocked" | "shut-in" | "no-tool" | "loose"; copies: number[]; by: number | null; text: string };

const INSET = 0.3e-3; // points are taken this far inside a part: round faces are only about that exact
// A shaft drawn a hair bigger than its bore (the corners of a hex, a press fit) still slides through: a part
// met by this little of another is stopped only where a hair to any side meets it too.
const SNUG = 0.8e-3;
const SLIGHT = 0.15;
const FRONT = 0.25; // a face met flatter than this is slid along, not run into
const SHARE = 0.02;
const ENOUGH = 3;
const TRIANGLES = 90;

const points = new WeakMap<THREE.BufferGeometry, THREE.Vector3[]>();
// Points just inside a part's surface, spread over its triangles (its own frame).
function pointsOf(g: THREE.BufferGeometry): THREE.Vector3[] {
  const kept = points.get(g);
  if (kept) return kept;
  const pos = g.attributes.position;
  const idx = g.index!;
  const n = idx.count / 3;
  const t = new THREE.Triangle();
  const mid = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i += Math.max(1, n / TRIANGLES)) {
    const k = Math.floor(i) * 3;
    t.a.fromBufferAttribute(pos, idx.getX(k));
    t.b.fromBufferAttribute(pos, idx.getX(k + 1));
    t.c.fromBufferAttribute(pos, idx.getX(k + 2));
    if (t.getNormal(normal).lengthSq() === 0) continue;
    t.getMidpoint(mid);
    for (const c of [mid, t.a, t.b, t.c]) out.push(c.clone().lerp(mid, 0.1).addScaledVector(normal, -INSET));
  }
  points.set(g, out);
  return out;
}

export function makeBuild(list: Inst[]) {
  const boxes = worldBoxes(list);
  const inverse = list.map((c) => c.matrix.clone().invert());
  const ray = new THREE.Ray();

  // How many of copy a's points run into copy b, a moved by `from` and then along `way` (metres).
  const runsInto = (a: number, b: number, from: THREE.Vector3, way: THREE.Vector3, snug = false) => {
    const bvh = list[b].geometry.boundsTree as MeshBVH | undefined;
    if (!bvh) return { hits: 0, of: 0 };
    const far = way.length();
    const dir = way.clone().divideScalar(far);
    const reach = boxes[b].clone().expandByScalar(1e-4);
    const localDir = dir.clone().transformDirection(inverse[b]);
    let hits = 0;
    const pts = pointsOf(list[a].geometry);
    const span = new THREE.Box3();
    const end = new THREE.Vector3();
    // Only going in counts: a screw in its tapped hole starts inside the other part and comes out.
    const goesIn = () => bvh.raycast(ray, THREE.DoubleSide).some((h) => h.distance <= far && h.face!.normal.dot(localDir) < -FRONT);
    const [u, v] = [new THREE.Vector3(), new THREE.Vector3()];
    if (snug) u.crossVectors(localDir, Math.abs(localDir.x) < 0.7 ? v.set(1, 0, 0) : v.set(0, 1, 0)).normalize();
    v.crossVectors(localDir, u);
    const start = new THREE.Vector3();
    const besideToo = () => {
      start.copy(ray.origin);
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        ray.origin.copy(start).addScaledVector(u, SNUG * Math.cos(a)).addScaledVector(v, SNUG * Math.sin(a));
        if (!goesIn()) return false;
      }
      return true;
    };
    for (const q of pts) {
      ray.origin.copy(q).applyMatrix4(list[a].matrix).add(from);
      span.makeEmpty().expandByPoint(ray.origin).expandByPoint(end.copy(ray.origin).add(way));
      if (!span.intersectsBox(reach)) continue;
      ray.origin.applyMatrix4(inverse[b]);
      ray.direction.copy(localDir);
      if (goesIn() && (!snug || besideToo())) hits++;
    }
    return { hits, of: pts.length };
  };

  // A belt bends: it goes over the edge of the pulley it is on, neither stops the other.
  const bends = (a: number, b: number) => boxes[a].intersectsBox(boxes[b]) && beltAndPulley(list[a], list[b]);

  // Everything the moving copies run into on their way out of their place along `out` (points in mm, from
  // the place outwards), and how much of it, the worst first. `enough`: stop once one is worse than this.
  const allInTheWay = (moving: readonly number[], there: readonly number[], out: readonly V3[], enough = Infinity): { by: number; share: number }[] => {
    const found = new Map<number, number>();
    const at = new THREE.Vector3();
    search: for (const p of out) {
      const to = new THREE.Vector3(...p).divideScalar(1000);
      const way = to.clone().sub(at);
      if (way.lengthSq() < 1e-10) continue;
      const back = way.clone().negate();
      for (const m of moving) {
        const swept = boxes[m].clone().translate(at).union(boxes[m].clone().translate(to));
        for (const b of there) {
          if (!swept.intersectsBox(boxes[b]) || bends(m, b)) continue;
          // Both ways round: a pin through a big plate is found from the pin's side.
          for (const turned of [false, true]) {
            const run = (snug: boolean) => (turned ? runsInto(b, m, at.clone().negate(), back, snug) : runsInto(m, b, at, way, snug));
            const met = (r: { hits: number; of: number }) => r.hits >= ENOUGH && r.hits / r.of >= SHARE;
            const r = run(false);
            if (!met(r) || (r.hits / r.of < SLIGHT && !met(run(true)))) continue;
            const share = r.hits / r.of;
            if (share > (found.get(b) ?? 0)) found.set(b, share);
            if (share > enough) break search;
          }
        }
      }
      at.copy(to);
    }
    return [...found].map(([by, share]) => ({ by, share })).sort((x, y) => y.share - x.share);
  };
  // The worst one, or null when the way is free.
  const inTheWay = (moving: readonly number[], there: readonly number[], out: readonly V3[], enough?: number): { by: number; share: number } | null => allInTheWay(moving, there, out, enough)[0] ?? null;

  // The ways these copies can go straight out, best first: along the model's axes and their own round
  // features' (a screw goes out head first). `mm`: how far, for each way or for all. `prefer`: ways tried
  // before those; `first`: stop at the first free one.
  const waysOut = (moving: readonly number[], there: readonly number[], mm: number | ((dir: THREE.Vector3) => number) = 120, opts: { prefer?: readonly THREE.Vector3[]; first?: boolean } = {}): { way: V3; by: number | null; share: number }[] => {
    const dirs: THREE.Vector3[] = [];
    const one = (x: THREE.Vector3) => {
      if (!dirs.some((y) => y.dot(x) > 0.999)) dirs.push(x);
    };
    const add = (d: THREE.Vector3) => {
      for (const s of [1, -1]) one(d.clone().multiplyScalar(s));
    };
    for (const d of opts.prefer ?? []) one(d.clone().normalize());
    const first = list[moving[0]];
    const s = isConnector(first.name) ? screwOf(list, moving[0]) : null;
    if (s) one(s.dir.clone().negate());
    for (const [x, y, z] of [[0, 0, 1], [1, 0, 0], [0, 1, 0]]) add(new THREE.Vector3(x, y, z));
    const round = cylinders(first.geometry).reduce<ReturnType<typeof cylinders>[number] | null>((a, b) => (!a || b.area > a.area ? b : a), null);
    if (round) add(axisOf(worldCyl(round, first.matrix)));
    const found: { way: V3; by: number | null; share: number; i: number }[] = [];
    for (const [i, d] of dirs.entries()) {
      const way = d.clone().multiplyScalar(typeof mm === "number" ? mm : mm(d)).toArray().map((n) => Math.round(n * 10) / 10) as V3;
      // Looking for one way only, a worse one than the best so far needn't be measured to its end.
      const hit = inTheWay(moving, there, [way], opts.first ? Math.min(...found.map((f) => f.share)) : undefined);
      found.push({ way, by: hit?.by ?? null, share: hit?.share ?? 0, i });
      if (opts.first && !hit) break;
    }
    return found.sort((a, b) => a.share - b.share || a.i - b.i).map(({ way, by, share }) => ({ way, by, share }));
  };

  // The steps, in build order, against each other. `columns`: what each place is made of.
  const check = async (steps: readonly BuildStep[], columns: readonly { name: string; copies: readonly number[] }[]): Promise<StepIssue[]> => {
    const issues: StepIssue[] = [];
    const name = (i: number) => list[i].name;
    for (const col of columns) {
      const where = new Map<number, string[]>();
      for (const s of steps) if (s.column === col.name) for (const c of new Set(s.adds)) where.set(c, [...(where.get(c) ?? []), s.name]);
      const none = col.copies.filter((c) => !where.has(c));
      if (none.length) issues.push({ step: null, kind: "forgotten", copies: none, by: null, text: `in no step of ${col.name}` });
      const twice = new Map<string, number[]>();
      for (const [c, names] of where) if (names.length > 1) twice.set(names.join(" and "), [...(twice.get(names.join(" and ")) ?? []), c]);
      for (const [names, copies] of twice) issues.push({ step: null, kind: "twice", copies, by: null, text: `in ${names}` });
    }

    const touching = new Map<number, number[]>();
    for (const [a, b] of await contacts(list, boxes)) {
      touching.set(a, [...(touching.get(a) ?? []), b]);
      touching.set(b, [...(touching.get(b) ?? []), a]);
    }
    const there = new Map<string, Set<number>>();
    for (const s of steps) {
      const before = there.get(s.column) ?? new Set<number>();
      const own = [...new Set(s.adds)].filter((c) => !before.has(c));
      // Parts of this step with no movement are there; the moving ones go in one move after another.
      const moving = new Set(s.moves.flatMap((m) => m.copies));
      const now = new Set([...before, ...own.filter((c) => !moving.has(c))]);
      for (const m of s.moves) {
        const mine = m.copies.filter((c) => own.includes(c));
        if (!mine.length) continue;
        const obstacles = [...now].filter((c) => !mine.includes(c));
        const hit = inTheWay(mine, obstacles, [...m.path].reverse());
        if (hit) {
          const free = waysOut(mine, obstacles).find((w) => w.by === null);
          issues.push({ step: s.name, kind: free ? "blocked" : "shut-in", copies: mine, by: hit.by, text: free ? `runs into ${name(hit.by)} on its way in; free way in: from ${wayName(free.way)}` : `runs into ${name(hit.by)}, and no straight way in is free: does it go in earlier?` });
        }
        for (const c of mine) now.add(c);
      }
      // Something that has no movement in the pictures still has to fit in.
      const still = own.filter((c) => !moving.has(c));
      if (before.size)
        for (const c of still) {
          const ways = waysOut([c], [...before], 80);
          if (ways.every((w) => w.by !== null)) issues.push({ step: s.name, kind: "shut-in", copies: [c], by: ways[0].by, text: `is shut in by ${name(ways[0].by!)} and others: does it go in earlier?` });
        }
      // Room for a key on this step's screws, with what is there by now.
      const present = [...before, ...own];
      const sub = present.map((c) => ({ ...list[c], key: String(c) }));
      const mine = new Set(own.map(String));
      const screws = sub.flatMap((c, i) => (mine.has(c.key) && isConnector(c.name) ? (screwOf(sub, i) ?? []) : []));
      for (const f of accessChecks(sub, present.map((c) => boxes[c]), screws)) if (mine.has(f.keys[0])) issues.push({ step: s.name, kind: "no-tool", copies: [Number(f.keys[0])], by: Number(f.keys[1]), text: f.text.slice(f.text.indexOf(": ") + 2) });
      // Each new part must reach what is there already, itself or through the others of the step.
      if (before.size) {
        const reach = new Set<number>();
        const queue = own.filter((c) => (touching.get(c) ?? []).some((t) => before.has(t)));
        for (let c = queue.pop(); c !== undefined; c = queue.pop()) {
          if (reach.has(c)) continue;
          reach.add(c);
          queue.push(...(touching.get(c) ?? []).filter((t) => own.includes(t)));
        }
        const loose = own.filter((c) => !reach.has(c));
        if (loose.length) issues.push({ step: s.name, kind: "loose", copies: loose, by: null, text: "touches nothing that is there yet" });
      }
      for (const c of own) before.add(c);
      there.set(s.column, before);
    }
    return issues;
  };

  return { boxes, inTheWay, allInTheWay, waysOut, check };
}

const NAMES: [string, V3][] = [["above", [0, 0, 1]], ["below", [0, 0, -1]], ["left", [-1, 0, 0]], ["right", [1, 0, 0]], ["front", [0, -1, 0]], ["behind", [0, 1, 0]]];
export const WAYS = Object.fromEntries(NAMES) as Record<string, V3>;
export function wayName(v: V3): string {
  const l = Math.hypot(...v) || 1;
  return NAMES.find(([, d]) => (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / l > 0.99)?.[0] ?? `[${v.map((n) => Math.round((n / l) * 100) / 100).join(", ")}]`;
}
