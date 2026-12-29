import * as THREE from "three";
import { contacts, isConnector, type Inst } from "@/lib/check/connections";
import { makeBuild } from "./check";
import type { V3 } from "./guide";

// The order a system is most practically built in (Harel, 2026-12-29: "work out how to get Claude to
// generate the most practical order, the way someone would really build it"), found by taking it apart
// in the computer: what can come off now, outside first, comes off; read backwards, that is an order that
// can surely be built. On top of that, the builder's rules: one base part everything hangs on; a group
// that hangs on the rest through little and can go in whole is built on the bench as a sub-assembly;
// screws, nuts and washers go in with the last of the parts they join; motors and electronics late; few
// turn-overs. Every step says why it comes where it does. Claude starts its draft from this
// (`npm run cad -- order`, .claude/skills/assembly-steps/) and changes what the computer can't know.
// Pure; reads the kept 3D model only. Copies are places in the list; metres; ways in mm, out of place.

export type OrderStep = {
  parts: number[]; // put in together (the copies of one part, or a part alone)
  fasteners: number[]; // the screws, nuts and washers that go in with them
  way: V3 | null; // the way in, as a path from where it starts to its place reversed (out of place), mm; null: laid down first
  sub: number | null; // a sub-assembly built on the bench, going in whole
  why: string[]; // why here
  tight: boolean; // no straight way in was free: tilted in, pressed, or the order is wrong here
};
export type OrderSub = { id: number; parts: number[]; base: number; steps: OrderStep[] };
export type Order = { base: number; steps: OrderStep[]; subs: OrderSub[]; turns: number; touching: [number, number][] };

const SMALL = /\bnuts?\b|nyloc|keps|\bwashers?\b|\binserts?\b|helicoil/i;
export const isSmall = (name: string) => isConnector(name) || SMALL.test(name);
// Belts and chains loop round their pulleys and never slide out straight: they go on with the last of them.
const LOOP = /\bbelts?\b|\bchains?\b/i;
const rides = (name: string) => isSmall(name) || LOOP.test(name);
// What goes in late: it gets in the way and is easy to damage (Harel's draft rules, knowledge/rules.md).
const LATE = /motor|kraken|falcon|\bneo\b|vortex|minion|radio|battery|roborio|\bpd[hp]\b|sensor|encoder|camera|limelight|cable|wire|\bled\b|switch|breaker|canivore|pigeon/i;

const MOST_GROUP = 40;
const MIN_SUB = 3;
const STUCK_TRIES = 6; // when nothing comes off alone, this many of the outermost are tried as bunches // big parts in a group worth building on the bench

type Build = ReturnType<typeof makeBuild>;

export async function findOrder(list: Inst[], opts: { touching?: [number, number][]; log?: (text: string) => void } = {}): Promise<Order> {
  const log = opts.log ?? (() => {});
  let t = Date.now();
  const lap = (what: string) => {
    log(`${what}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    t = Date.now();
  };
  const build = makeBuild(list);
  const touching = opts.touching ?? (await contacts(list, build.boxes));
  lap("touching");
  const small = new Set(list.flatMap((c, i) => (rides(c.name) ? [i] : [])));
  const big = list.map((_, i) => i).filter((i) => !small.has(i));
  const near = new Map<number, Set<number>>();
  for (const [a, b] of touching) {
    near.set(a, (near.get(a) ?? new Set()).add(b));
    near.set(b, (near.get(b) ?? new Set()).add(a));
  }
  const vol = (i: number) => {
    const s = build.boxes[i].getSize(new THREE.Vector3());
    return s.x * s.y * s.z;
  };
  const bigNear = (i: number) => [...(near.get(i) ?? [])].filter((j) => !small.has(j));

  // The base: what most of it hangs on, a big part with the most others touching it.
  const most = Math.max(1e-12, ...big.map(vol));
  const baseOf = (of: readonly number[]) => of.reduce((a, b) => (score(b) > score(a) ? b : a));
  const score = (i: number) => bigNear(i).length + (vol(i) / most) * 6;
  const base = baseOf(big);

  // Groups that hang on the frame through little: the parts left joined once the frame is taken away.
  const frame = new Set(big.filter((i) => i === base || vol(i) >= vol(base) * 0.2 || (bigNear(i).length >= 6 && vol(i) >= vol(base) * 0.05)));
  const groups: number[][] = [];
  const seen = new Set<number>();
  for (const s of big) {
    if (frame.has(s) || seen.has(s)) continue;
    const g: number[] = [];
    const queue = [s];
    for (let c = queue.pop(); c !== undefined; c = queue.pop()) {
      if (seen.has(c)) continue;
      seen.add(c);
      g.push(c);
      queue.push(...bigNear(c).filter((j) => !frame.has(j) && !seen.has(j)));
    }
    groups.push(g);
  }
  // A group goes in whole when it can, with everything else of the system there: built on the bench.
  const others = (g: readonly number[]) => big.filter((i) => !g.includes(i));
  const subs: OrderSub[] = [];
  for (const g of groups) {
    if (g.length < MIN_SUB || g.length > MOST_GROUP) continue;
    const free = build.waysOut(g, others(g), 120, { first: true }).find((w) => w.by === null);
    if (!free) continue;
    // Built on the bench: its own order, on its own base.
    const inner = await takeApart(list, build, g, baseOf(g), near, small);
    subs.push({ id: subs.length, parts: g, base: inner.base, steps: inner.steps });
  }
  lap(`${subs.length} sub-assemblies`);
  const main = await takeApart(list, build, big, base, near, small, subs, log);
  // The fasteners: each one with the last of the parts it joins, inside a sub-assembly when all of them are in it.
  lap("taken apart");
  placeFasteners(build, [...small], near, main.steps, subs);
  const turns = turnsOf(main.steps) + subs.reduce((n, s) => n + turnsOf(s.steps), 0);
  return { base, steps: main.steps, subs, turns, touching };
}

// Takes `parts` apart from the outside in; returns the steps in build order (the reverse).
async function takeApart(list: Inst[], build: Build, parts: readonly number[], base: number, near: ReadonlyMap<number, ReadonlySet<number>>, small: ReadonlySet<number>, subs: readonly OrderSub[] = [], log: (text: string) => void = () => {}): Promise<{ base: number; steps: OrderStep[] }> {
  const { boxes } = build;
  const units: { id: string; parts: number[]; sub: number | null; key: string }[] = [];
  const inSub = new Map<number, OrderSub>();
  for (const s of subs) for (const p of s.parts) if (parts.includes(p)) inSub.set(p, s);
  for (const s of subs) if (s.parts.some((p) => parts.includes(p))) units.push({ id: `s${s.id}`, parts: s.parts, sub: s.id, key: `sub${s.id}` });
  for (const p of parts) if (!inSub.has(p) && p !== base) units.push({ id: String(p), parts: [p], sub: null, key: list[p].key });
  const there = new Set(parts);
  const mid = boxes[base].getCenter(new THREE.Vector3());
  const span = boxes[base].getSize(new THREE.Vector3()).length() || 1;
  const centre = (u: { parts: number[] }) => u.parts.reduce((b, p) => b.union(boxes[p]), new THREE.Box3()).getCenter(new THREE.Vector3());
  const ties = (u: { parts: number[] }) => u.parts.reduce((n, p) => n + [...(near.get(p) ?? [])].filter((j) => there.has(j) && !small.has(j) && !u.parts.includes(j)).length, 0);
  type Free = { way: V3 | null; by: number | null; share: number; least: V3 | null; blockers?: Set<number> };
  const kept = new Map<string, Free>();
  const freeOf = (u: (typeof units)[number]): Free => {
    const k = kept.get(u.id);
    if (k) return k;
    const ways = build.waysOut(u.parts, [...there].filter((p) => !u.parts.includes(p)), 120, { first: true });
    const best = ways.find((w) => w.by === null);
    // Stuck: what blocks each way. It is looked at again only once one of those has come off.
    const f = { way: best?.way ?? null, by: best ? null : (ways[0]?.by ?? null), share: best ? 0 : (ways[0]?.share ?? 1), least: ways[0]?.way ?? null, blockers: best ? undefined : new Set(ways.flatMap((w) => (w.by === null ? [] : [w.by]))) };
    kept.set(u.id, f);
    return f;
  };
  const off: OrderStep[] = []; // in the order they came off
  const blocked = new Map<string, number>(); // a unit and what was last in its way
  let left = [...units];
  const take = (group: typeof units, f: Free, tight: boolean) => {
    const step: OrderStep = { parts: group.flatMap((u) => u.parts), fasteners: [], way: f.way, sub: group[0].sub, why: [], tight };
    // What was in its way came off first, so it goes in after this one (and not the base: that never comes off).
    for (const by of new Set(group.flatMap((u) => blocked.get(u.id) ?? []))) if (!there.has(by)) step.why.push(`before ${list[by].name}, which closes the way in`);
    off.push(step);
    if (off.length % 25 === 0 || tight) log(`  ${off.length} off, ${left.length - group.length} left${tight ? " (stuck)" : ""}`);
    const gone = group.flatMap((u) => u.parts);
    for (const p of gone) there.delete(p);
    left = left.filter((u) => !group.includes(u));
    // What might be free now: only what was stuck behind what went. A part free to come out stays free.
    for (const u of left) {
      const k = kept.get(u.id);
      if (k && !k.way && gone.some((p) => k.blockers?.has(p))) kept.delete(u.id);
    }
  };
  while (left.length) {
    const free = left.flatMap((u) => {
      const f = freeOf(u);
      if (!f.way) {
        if (f.by !== null) blocked.set(u.id, f.by);
        return [];
      }
      return [{ u, f }];
    });
    if (free.length) {
      // What comes off first is built last: motors and electronics, the outside, what little holds, going up.
      const rank = ({ u, f }: (typeof free)[number]) =>
        (u.parts.some((p) => LATE.test(list[p].name)) ? 3 : 0) + centre(u).distanceTo(mid) / span - ties(u) * 0.3 + (f.way![2] > 1e-6 ? 0.5 : 0) + (f.way![2] < -1e-6 ? -0.5 : 0);
      const best = free.reduce((a, b) => (rank(b) > rank(a) ? b : a));
      // The other copies of the same part that are free too go in the same step ("the same thing four times").
      const same = best.u.sub === null ? free.filter((x) => x !== best && x.u.key === best.u.key && x.u.sub === null).map((x) => x.u) : [];
      take([best.u, ...same], best.f, false);
      continue;
    }
    // Nothing comes off alone: the smallest bunch that does, grown by what is in the way.
    let found: { list: typeof units; f: Free } | null = null;
    const outside = [...left].sort((a, b) => centre(b).distanceTo(mid) - centre(a).distanceTo(mid)).slice(0, STUCK_TRIES);
    for (const u of outside) {
      const bunch = [u];
      for (let k = 0; k < 4; k++) {
        const ps = bunch.flatMap((x) => x.parts);
        const ways = build.waysOut(ps, [...there].filter((p) => !ps.includes(p)));
        const ok = ways.find((w) => w.by === null);
        if (ok) {
          if (!found || ps.length < found.list.flatMap((x) => x.parts).length) found = { list: [...bunch], f: { way: ok.way, by: null, share: 0, least: ok.way } };
          break;
        }
        const by = ways[0]?.by;
        const next = by === null || by === undefined || by === base ? undefined : left.find((x) => x.parts.includes(by) && !bunch.includes(x));
        if (!next || ps.length > MOST_GROUP) break;
        bunch.push(next);
      }
    }
    if (found) {
      take(found.list, found.f, false);
      continue;
    }
    // Shut in every way: the least stuck goes, and the step says so.
    const least = left.map((u) => ({ u, f: freeOf(u) })).reduce((a, b) => (b.f.share < a.f.share ? b : a));
    take([least.u], { ...least.f, way: least.f.least }, true);
  }
  const steps = joinJobs(list, near, [{ parts: [base], fasteners: [], way: null, sub: null, why: [`the base: ${list[base].name} lies on the bench and the rest goes on it`], tight: false } as OrderStep, ...off.reverse()]);
  let below = false;
  for (const s of steps) {
    const z = s.way ? Math.sign(Math.round(s.way[2])) : 0;
    if (z < 0 && !below) s.why.push(`goes in from below: turn it over first`);
    if (z > 0 && below) s.why.push(`goes in from above: turn it back first`);
    if (z) below = z < 0;
  }
  return { base, steps };
}

// One job is one step (knowledge/rules.md): parts that go in one after the other the same way, each touching
// what went just before (a stack on a shaft), join, up to MOST_KINDS different parts. A "before X" why
// about a part of the same step says nothing any more.
const MOST_KINDS = 6;
function joinJobs(list: Inst[], near: ReadonlyMap<number, ReadonlySet<number>>, steps: OrderStep[]): OrderStep[] {
  const out: OrderStep[] = [];
  const same = (a: V3 | null, b: V3 | null) => !!a && !!b && (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b)) > 0.99;
  for (const s of steps) {
    const last = out.at(-1);
    const joins =
      last && last.sub === null && s.sub === null && !last.tight && !s.tight && same(last.way, s.way) &&
      s.parts.some((p) => last.parts.some((q) => near.get(p)?.has(q))) &&
      new Set([...last.parts, ...s.parts].map((p) => list[p].key)).size <= MOST_KINDS;
    if (joins) out[out.length - 1] = { ...last, parts: [...last.parts, ...s.parts], fasteners: [...last.fasteners, ...s.fasteners], why: [...last.why, ...s.why] };
    else out.push({ ...s, why: [...s.why] });
  }
  for (const s of out) {
    const names = new Set(s.parts.map((p) => list[p].name));
    s.why = [...new Set(s.why)].filter((w) => ![...names].some((n) => w.startsWith(`before ${n}, `)));
  }
  return out;
}

// How many times the build is turned over: each change between parts going in from below and from above.
function turnsOf(steps: readonly OrderStep[]): number {
  let n = 0;
  let below = false;
  for (const s of steps) {
    const z = s.way ? Math.sign(Math.round(s.way[2])) : 0;
    if (z && z < 0 !== below) {
      n++;
      below = z < 0;
    }
  }
  return n;
}

// Each screw, nut and washer joins the step of the last of the parts it touches.
function placeFasteners(build: Build, small: readonly number[], near: ReadonlyMap<number, ReadonlySet<number>>, main: OrderStep[], subs: OrderSub[]) {
  const where = new Map<number, { list: OrderStep[]; at: number }>();
  main.forEach((s, at) => s.parts.forEach((p) => where.set(p, { list: main, at })));
  const subWhere = new Map<number, { list: OrderStep[]; at: number; sub: OrderSub }>();
  for (const sub of subs) sub.steps.forEach((s, at) => s.parts.forEach((p) => subWhere.set(p, { list: sub.steps, at, sub })));
  const smallSet = new Set(small);
  // Nuts and washers touch only their screw sometimes: through it, to its parts.
  const partsOf = (f: number, seen = new Set<number>()): number[] => {
    seen.add(f);
    return [...(near.get(f) ?? [])].flatMap((j) => (seen.has(j) ? [] : smallSet.has(j) ? partsOf(j, seen) : [j]));
  };
  for (const f of small) {
    let parts = [...new Set(partsOf(f))];
    if (!parts.length) {
      // Touching nothing: the nearest part.
      const c = build.boxes[f].getCenter(new THREE.Vector3());
      const all = [...where.keys(), ...subWhere.keys()];
      if (!all.length) continue;
      parts = [all.reduce((a, b) => (build.boxes[b].distanceToPoint(c) < build.boxes[a].distanceToPoint(c) ? b : a))];
    }
    // All in one sub-assembly: built with it there.
    const insub = parts.map((p) => subWhere.get(p));
    if (insub.every((w) => w && w.sub === insub[0]!.sub)) {
      const last = insub.reduce((a, b) => (b!.at > a!.at ? b : a))!;
      last.list[last.at].fasteners.push(f);
      continue;
    }
    // Else in the system's own column: a sub-assembly's parts are there from its step on.
    const at = parts.map((p) => where.get(p)?.at ?? main.findIndex((s) => s.sub !== null && s.sub === subWhere.get(p)?.sub.id)).filter((n) => n >= 0);
    if (!at.length) continue;
    main[Math.max(...at)].fasteners.push(f);
  }
}
