// "Take it apart" (Harel, 2026-12-29): what the 3D answers when a part is tapped off a finished system:
// the screws that hold it, the way each of them and the part itself comes out, and what stops them.
// The ways and the screws are the ones the steps are checked with (check.ts, lib/check/connections.ts).
// Pure, run in a worker (components/assembly/apart/apartWorker.ts). Copies are places in the list of
// placed copies; metres, ways in mm.
import * as THREE from "three";
import type { MeshBVH } from "three-mesh-bvh";
import { isBelt } from "@/lib/check/clash";
import { goesThrough, holesOn, isConnector, screwOf, type Inst } from "@/lib/check/connections";
import type { TakeMove } from "./apart";
import type { makeBuild } from "./check";
import type { V3 } from "./guide";

type Build = ReturnType<typeof makeBuild>;
// A screw (or rivet): the parts it goes through, the nuts and washers on it, and the way it comes out.
export type Hold = { screw: number; parts: number[]; on: number[]; out: V3; len: number };

export function holdsOf(list: Inst[], boxes: THREE.Box3[]): Hold[] {
  return list.flatMap((c, i): Hold[] => {
    if (!isConnector(c.name)) return [];
    const s = screwOf(list, i);
    if (!s) return [];
    const holes = holesOn(list, boxes, s);
    const pick = (small: boolean) => [...new Set(holes.filter((h) => (h.nut || h.washer) === small && (small || goesThrough(h, s))).map((h) => h.j))];
    return [{ screw: i, parts: pick(false), on: pick(true), out: s.dir.clone().negate().toArray() as V3, len: s.len * 1000 }];
  });
}

export type Plan = {
  screws: number; // how many screws and rivets go first
  moves: TakeMove<number>[]; // what goes out, in turn: nuts, screws, washers, then the part
  with: number[]; // what sits on the part and comes off with it (its bearings, the wheels on a shaft)
  by: number[]; // what is in the way, the worst first
};

const MOST_IN_WAY = 4;
const MOST_WITH = 40;
const WITH_MS = 500; // how long to look for a way with what sits on it
const BEND_MS = 200; // how long to look for a way with a corner before it is called shut in
const unit = (v: V3) => new THREE.Vector3(...v).normalize();
const round = (v: THREE.Vector3): V3 => v.toArray().map((n) => Math.round(n * 10) / 10 || 0) as V3;

export function makePlanner(list: Inst[], build: Build, holds: readonly Hold[]) {
  const { boxes, inTheWay, allInTheWay, waysOut } = build;
  const small = new Set(holds.flatMap((h) => [h.screw, ...h.on]));

  // The screws, nuts and washers that keep these from coming off. The parts' own aren't "holding" them.
  const holding = (parts: readonly number[], there: ReadonlySet<number>) => holds.filter((h) => there.has(h.screw) && !parts.includes(h.screw) && h.parts.some((p) => parts.includes(p)));

  // How far it slides: out of its own depth, and far enough to be seen going.
  const far = (parts: readonly number[]) => {
    const box = parts.reduce((b, i) => b.union(boxes[i]), new THREE.Box3());
    const size = box.getSize(new THREE.Vector3());
    const most = Math.max(size.x, size.y, size.z);
    return (d: THREE.Vector3) => {
      const deep = Math.abs(d.x) * size.x + Math.abs(d.y) * size.y + Math.abs(d.z) * size.z;
      return Math.min(250, Math.max(40, deep * 1200 + 20, most * 300));
    };
  };

  // A way out with one corner: a little one way, then off another.
  const bent = (moving: readonly number[], there: readonly number[]): V3[] | null => {
    const until = performance.now() + BEND_MS;
    const free = (out: V3[]) => !inTheWay(moving, there, out, 0); // the first thing it meets will do
    const ways = waysOut(moving, [], far(moving)).map((w) => w.way);
    for (const hop of [15, 30, 80])
      for (const a of ways) {
        if (performance.now() > until) return null;
        const first = round(unit(a).multiplyScalar(hop));
        if (!free([first])) continue;
        for (const b of ways) {
          if (Math.abs(unit(a).dot(unit(b))) > 0.9) continue;
          if (performance.now() > until) return null;
          const out: V3[] = [first, round(new THREE.Vector3(...first).add(new THREE.Vector3(...b)))];
          if (free(out)) return out;
        }
      }
    return null;
  };

  const partOut = (parts: readonly number[], there: readonly number[], prefer: readonly THREE.Vector3[], straight: boolean): { out: V3[]; by: number[] } => {
    if (!there.length) return { out: [round(new THREE.Vector3(0, 0, 1).multiplyScalar(far(parts)(new THREE.Vector3(0, 0, 1))))], by: [] };
    const ways = waysOut(parts, there, far(parts), { prefer, first: true });
    if (ways[0].by === null) return { out: [ways[0].way], by: [] };
    const corner = straight ? null : bent(parts, there);
    return corner ? { out: corner, by: [] } : { out: [ways[0].way], by: allInTheWay(parts, there, [ways[0].way]).map((h) => h.by) };
  };

  // Shut in only by what sits on it: the bearings pressed in a plate, the wheels between a shaft's ends.
  // They come off with it, along the way that takes the fewest. Smaller things only: a shaft doesn't take
  // the plate it stands in along.
  const sizes = new Map<number, { long: number; vol: number }>();
  const sizeOf = (i: number) => {
    const g = list[i].geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const s = g.boundingBox!.getSize(new THREE.Vector3());
    return sizes.get(i) ?? sizes.set(i, { long: Math.max(s.x, s.y, s.z), vol: s.x * s.y * s.z }).get(i)!;
  };
  const together = (parts: readonly number[], there: readonly number[], prefer: readonly THREE.Vector3[]): { copies: number[]; out: V3[] } | null => {
    const until = performance.now() + WITH_MS;
    const long = Math.max(...parts.map((i) => sizeOf(i).long));
    const vol = Math.max(...parts.map((i) => sizeOf(i).vol));
    const isThere = new Set(there);
    // A belt goes round something else too, and a screw to what stays keeps a part where it is.
    const mayCome = (i: number) => !isBelt(list[i].name) && sizeOf(i).long <= long && sizeOf(i).vol <= 2 * vol && !holds.some((h) => (h.screw === i || h.parts.includes(i)) && isThere.has(h.screw));
    let best: { copies: number[]; out: V3[] } | null = null;
    ways: for (const { way } of waysOut(parts, [], far(parts), { prefer })) {
      const all = [...parts];
      for (let next: readonly number[] = parts; next.length; ) {
        if (performance.now() > until) return best;
        const more = [...new Set(next.flatMap((c) => allInTheWay([c], there.filter((x) => !all.includes(x)), [way]).map((h) => h.by)))];
        if (all.length + more.length > (best?.copies.length ?? parts.length + MOST_WITH) || !more.every(mayCome)) continue ways;
        all.push(...more);
        next = more;
      }
      if (!best || all.length < best.copies.length) best = { copies: all, out: [way] };
    }
    return best;
  };

  // Screws go out head first, the ones with one way together.
  const screwsOut = (screws: readonly Hold[], there: readonly number[]): { moves: TakeMove<number>[]; by: number[] } => {
    const groups = new Map<string, { copies: number[]; out: V3[] }>();
    const by: number[] = [];
    const longest = new Map<string, number>();
    const dirOf = (h: Hold) => h.out.map((n) => Math.round(n * 100) / 100 || 0).join();
    for (const h of screws) longest.set(dirOf(h), Math.max(longest.get(dirOf(h)) ?? 0, h.len));
    for (const h of screws) {
      const out = unit(h.out);
      const tries = [Math.max(40, longest.get(dirOf(h))! + 25), h.len + 4].map((mm) => round(out.clone().multiplyScalar(mm)));
      const free = tries.find((w) => !inTheWay([h.screw], there, [w]));
      const way = free ?? tries[1];
      if (!free) by.push(...allInTheWay([h.screw], there, [way]).map((x) => x.by));
      const k = way.join();
      (groups.get(k) ?? groups.set(k, { copies: [], out: [way] }).get(k)!).copies.push(h.screw);
    }
    return { moves: [...groups.values()], by };
  };

  // What to do to take `parts` off what is `there` (themselves in it). `screws` false: leave its screws in.
  // `straight`: no looking for a way with a corner.
  const plan = (parts: readonly number[], there: ReadonlySet<number>, screws = true, straight = false): Plan => {
    const holdsIt = screws ? holding(parts, there) : [];
    for (let round = 0; ; round++) {
      const p = planWith(parts, there, holdsIt, straight);
      // A screw through a slot, or a washer over its edge, holds it too: found by running into it.
      const more = round < 3 && screws ? holds.filter((h) => there.has(h.screw) && !parts.includes(h.screw) && !holdsIt.includes(h) && [h.screw, ...h.on].some((c) => p.by.includes(c) && parts.some((q) => close(c, q)))) : [];
      if (!more.length) return p;
      holdsIt.push(...more);
    }
  };
  const planWith = (parts: readonly number[], there: ReadonlySet<number>, first: readonly Hold[], straight: boolean): Plan => {
    const own = holds.filter((h) => parts.includes(h.screw));
    // The nuts and washers on a screw go with it.
    const extra = (hs: readonly Hold[]) => [...new Set(hs.flatMap((h) => h.on))].filter((c) => there.has(c) && !parts.includes(c));
    const gone = new Set<number>();
    const moves: TakeMove<number>[] = [];
    const by: number[] = [];
    let along: number[] = [];
    // Screws picked by themselves: their own way, with the nuts and washers on them.
    const onlySmall = parts.every((c) => small.has(c));
    // A screw that only the part itself keeps in (behind a motor, in its own shaft) goes out with it.
    const others = [...there].filter((c) => !parts.includes(c));
    const rides = onlySmall ? [] : first.filter((h) => {
      const way = [round(unit(h.out).multiplyScalar(h.len + 4))];
      const mine = [h.screw, ...h.on];
      return !!inTheWay([h.screw], parts, way) && !inTheWay([h.screw], others.filter((c) => !mine.includes(c)), way);
    });
    const riding = extra(rides).concat(rides.map((h) => h.screw));
    const going = onlySmall ? own : first.filter((h) => !rides.includes(h));
    const bits = extra(going).filter((c) => !riding.includes(c));
    const nuts = bits.filter((c) => !/washer/i.test(list[c].name));
    const besides = (mine: readonly number[]) => [...there].filter((c) => !gone.has(c) && !mine.includes(c));
    const ofScrews = screwsOut(going, besides([...going.map((h) => h.screw), ...bits]));
    for (const n of nuts) {
      // Off the end of its screw, or out of its pocket; never said to be in the way by itself.
      const h = going.find((x) => x.on.includes(n))!;
      moves.push({ copies: [n], out: [waysOut([n], besides([n, h.screw]), 30, { prefer: [unit(h.out).negate()], first: true })[0].way] });
      gone.add(n);
    }
    moves.push(...ofScrews.moves);
    by.push(...ofScrews.by);
    going.forEach((h) => gone.add(h.screw));
    for (const w of bits.filter((c) => !nuts.includes(c))) {
      moves.push({ copies: [w], out: [round(unit(going.find((x) => x.on.includes(w))!.out).multiplyScalar(30))] });
      gone.add(w);
    }
    const rest = [...parts.filter((c) => !gone.has(c)), ...riding];
    if (rest.length) {
      // The way its screws come out first, or the other side of them; then flat off its widest face.
      const votes = new Map<string, { d: THREE.Vector3; n: number }>();
      for (const h of first) {
        const k = h.out.map((n) => Math.round(n * 10)).join();
        const v = votes.get(k) ?? { d: unit(h.out), n: 0 };
        v.n++;
        votes.set(k, v);
      }
      const prefer = [...votes.values()].sort((a, b) => b.n - a.n).flatMap(({ d }) => [d, d.clone().negate()]);
      const size = rest.reduce((b, i) => b.union(boxes[i]), new THREE.Box3()).getSize(new THREE.Vector3());
      const sides = [size.x, size.y, size.z];
      const thin = sides.indexOf(Math.min(...sides));
      if (sides[thin] * 4 < [...sides].sort((a, b) => a - b)[1]) prefer.push(...[1, -1].map((s) => new THREE.Vector3().setComponent(thin, s)));
      const way = partOut(rest, besides(rest), prefer, straight);
      const group = way.by.length && !straight ? together(rest, besides(rest), prefer) : null;
      along = [...riding, ...(group?.copies.slice(rest.length) ?? [])];
      moves.push(group ?? { copies: rest, out: way.out });
      if (!group) by.push(...way.by);
    }
    return { screws: onlySmall ? 0 : going.length, moves, with: along, by: [...new Set(by)].filter((c) => !parts.includes(c)).slice(0, MOST_IN_WAY) };
  };

  // The other copies of a part that can come off now, one after the other, as one take.
  const others = (copies: readonly number[], there: ReadonlySet<number>): Plan => {
    const left = new Set(there);
    const all: Plan = { screws: 0, moves: [], with: [], by: [] };
    for (const c of copies) {
      if (!left.has(c)) continue;
      const p = plan([c], left, true, true);
      if (p.by.length) continue;
      all.screws += p.screws;
      for (const m of p.moves) {
        all.moves.push(m);
        m.copies.forEach((x) => left.delete(x));
      }
    }
    return all;
  };

  // A bunch that is to come off whole, with the screws that hold only its own parts together.
  const bunch = (parts: readonly number[], there: ReadonlySet<number>): number[] => {
    const own = new Set(parts);
    const inner = holds.filter((h) => there.has(h.screw) && h.parts.some((p) => own.has(p)) && h.parts.every((p) => own.has(p) || !there.has(p)));
    return [...new Set([...parts, ...[...inner, ...holds.filter((h) => own.has(h.screw))].flatMap((h) => [h.screw, ...h.on])])].filter((c) => there.has(c));
  };

  // Whether a step's parts can come off before the ones taken just before them (the two change places):
  // null when they can, else what stops it. `after`: what is left once both are gone.
  const swap = (first: readonly number[], then: readonly TakeMove<number>[], after: readonly number[]): number | null => {
    const second = new Set(then.flatMap((m) => m.copies));
    const held = holds.find((h) => first.includes(h.screw) && !second.has(h.screw) && h.parts.some((p) => second.has(p)));
    if (held) return held.screw;
    for (const m of then) {
      const hit = m.out.length ? inTheWay(m.copies, first, m.out) : null;
      if (hit) return hit.by;
    }
    // The first ones hold on to something without the others, or they would go in floating.
    if (!after.length) return null;
    return first.some((a) => holds.some((h) => h.screw === a && h.parts.some((p) => after.includes(p))) || after.some((b) => close(a, b))) ? null : then[0].copies[0];
  };
  const close = (a: number, b: number) => boxes[a].clone().expandByScalar(1e-3).intersectsBox(boxes[b]);

  // How much of these is seen from a direction (model frame, towards the eye), with the rest there. 0..1
  const seen = (parts: readonly number[], there: readonly number[], dir: THREE.Vector3): number => {
    const all = parts.reduce((b, i) => b.union(boxes[i]), new THREE.Box3());
    const reach = all.getSize(new THREE.Vector3()).length() + 3;
    const ray = new THREE.Ray(new THREE.Vector3(), dir);
    const local = new THREE.Ray();
    let hits = 0;
    let of = 0;
    for (const i of parts.slice(0, 12)) {
      const g = list[i].geometry;
      const pos = g.attributes.position;
      const idx = g.index!;
      const step = Math.max(3, Math.floor(idx.count / 3 / 40) * 3);
      const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let k = 0; k + 2 < idx.count; k += step) {
        a.fromBufferAttribute(pos, idx.getX(k)).applyMatrix4(list[i].matrix);
        b.fromBufferAttribute(pos, idx.getX(k + 1)).applyMatrix4(list[i].matrix);
        c.fromBufferAttribute(pos, idx.getX(k + 2)).applyMatrix4(list[i].matrix);
        const mid = a.clone().add(b).add(c).divideScalar(3);
        const normal = b.sub(a).cross(c.sub(a)).normalize();
        if (normal.dot(dir) < 0.05) continue; // turned away
        of++;
        ray.origin.copy(mid).addScaledVector(normal, 2e-4);
        const hidden = there.some((o) => {
          if (!ray.intersectsBox(boxes[o])) return false;
          const bvh = list[o].geometry.boundsTree as MeshBVH | undefined;
          return !!bvh?.raycastFirst(local.copy(ray).applyMatrix4(list[o].matrix.clone().invert()), THREE.DoubleSide, 0, reach);
        });
        if (!hidden) hits++;
      }
    }
    return of ? hits / of : 0;
  };

  // Where a step's picture is taken from (model frame): the way the member was looking when they tapped the
  // part, as long as it shows from there and doesn't come straight at the eye; else the best of a few.
  const look = (parts: readonly number[], there: readonly number[], out: V3 | null, from: V3): V3 => {
    const way = out ? unit(out) : null;
    const score = (d: THREE.Vector3) => seen(parts, there, d) - (way && Math.abs(way.dot(d)) > 0.92 ? 0.35 : 0);
    const mine = unit(from);
    const here = score(mine);
    if (here >= 0.45) return round100(mine);
    let best = { d: mine, s: here + 0.15 };
    for (const [x, y] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) for (const z of [0.75, -0.6]) {
      const d = new THREE.Vector3(x, y, z).normalize();
      const s = score(d) + (z > 0 ? 0.05 : 0) + 0.1 * d.dot(mine);
      if (s > best.s) best = { d, s };
    }
    return round100(best.d);
  };
  return { holding, plan, others, bunch, swap, look, small };
}
const round100 = (v: THREE.Vector3): V3 => v.toArray().map((n) => Math.round(n * 1000) / 1000) as V3;
