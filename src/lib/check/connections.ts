import * as THREE from "three";
import type { MeshBVH } from "three-mesh-bvh";
import { expectedOverlap } from "./clash";
import { along, axisOf, axisOffset, cylinders, lengthOf, worldCyl, type Cyl } from "./features";
import { findingId, type DesignFinding } from "./types";

// Phase 2 of the Design check (Harel's list, 2026-11-13): connections. Parts not attached to the
// rest of the robot, holes in parts that touch that don't line up, and each screw against the
// holes it goes through (tapped, clearance or loose; how much thread; long enough for its nut;
// sticking out), and parts held to each other by a single screw. All from the meshes' round faces
// (features.ts); model space, metres.

export type Inst = { key: string; name: string; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 };
type Opts = { pause?: () => Promise<void>; progress?: (done: number, total: number) => void };

export const GAP = 1e-3; // closer than this counts as touching (round faces are only 0.5 mm exact)

const NUT = /\bnuts?\b|nyloc|keps/i;
const WASHER = /\bwashers?\b/i;
const RIVET = /\brivets?\b/i;
const INSERT = /\binserts?\b|helicoil/i;
// Parts that sit round a screw by design and turn about it or don't care: not "held by one screw".
const ROUND = /standoff|spacer|bushing|washer|collar|bearing|pulley|gear|sprocket|wheel|hub|shaft|insert|nut|roller|bumper/i;

export const isScrew = (name: string) => expectedOverlap(name) === "screw or insert" && !NUT.test(name) && !WASHER.test(name) && !INSERT.test(name) && !RIVET.test(name);
export const isConnector = (name: string) => isScrew(name) || RIVET.test(name);

const mm = (m: number) => (m * 1000).toFixed(1);
const dia = (r: number) => `Ø${(r * 2000).toFixed(1)}`;
const pt = (v: THREE.Vector3): [number, number, number] => [v.x * 1000, v.y * 1000, v.z * 1000];

export function worldBoxes(list: Inst[]): THREE.Box3[] {
  return list.map((it) => {
    if (!it.geometry.boundingBox) it.geometry.computeBoundingBox();
    return it.geometry.boundingBox!.clone().applyMatrix4(it.matrix);
  });
}

// Which placed copies touch (or overlap): pairs closer than GAP, from their BVHs.
export async function contacts(list: Inst[], boxes: THREE.Box3[], opts: Opts = {}): Promise<[number, number][]> {
  const order = boxes.map((b, i) => ({ i, b: b.clone().expandByScalar(GAP / 2) })).sort((p, q) => p.b.min.x - q.b.min.x);
  const pairs: [number, number][] = [];
  for (let s = 0; s < order.length; s++) {
    for (let t = s + 1; t < order.length && order[t].b.min.x <= order[s].b.max.x; t++) {
      if (order[s].b.intersectsBox(order[t].b)) pairs.push([order[s].i, order[t].i]);
    }
  }
  const out: [number, number][] = [];
  const toLocal = new THREE.Matrix4();
  for (let p = 0; p < pairs.length; p++) {
    const [i, j] = pairs[p];
    const bvh = list[i].geometry.boundsTree as MeshBVH | undefined;
    if (bvh) {
      toLocal.copy(list[i].matrix).invert().multiply(list[j].matrix);
      if (bvh.closestPointToGeometry(list[j].geometry, toLocal, undefined, undefined, GAP, GAP)) out.push([i, j]);
    }
    opts.progress?.(p + 1, pairs.length);
    await opts.pause?.();
  }
  return out;
}

// How much of two touching copies' surfaces meet (m²): the area of the smaller one's surface that
// lies within GAP of the other, sampled at four points a triangle (a coarse triangle half on the
// contact counts half). Two plates bolted face to face share far more than an edge resting on a
// face, which is what the Naming panel's Suggest weighs (plan/part-naming.md).
const surface = new WeakMap<THREE.BufferGeometry, number>();
function surfaceOf(g: THREE.BufferGeometry): number {
  const kept = surface.get(g);
  if (kept !== undefined) return kept;
  const pos = g.attributes.position;
  const idx = g.index;
  const t = new THREE.Triangle();
  let s = 0;
  const n = idx ? idx.count : pos.count;
  for (let k = 0; k + 2 < n; k += 3) {
    const [a, b, c] = idx ? [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)] : [k, k + 1, k + 2];
    t.a.fromBufferAttribute(pos, a);
    t.b.fromBufferAttribute(pos, b);
    t.c.fromBufferAttribute(pos, c);
    s += t.getArea();
  }
  surface.set(g, s);
  return s;
}
export function touchArea(list: Inst[], i: number, j: number): number {
  // Sample the copy with less surface: its touching faces are the contact. (The other's big
  // triangles would count whole when their middle happens to touch.)
  const [s, o] = surfaceOf(list[i].geometry) <= surfaceOf(list[j].geometry) ? [list[i], list[j]] : [list[j], list[i]];
  const bvh = o.geometry.boundsTree as MeshBVH | undefined;
  if (!bvh) return 0;
  if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
  const near = o.geometry.boundingBox!.clone().expandByScalar(GAP);
  const toOther = new THREE.Matrix4().copy(o.matrix).invert().multiply(s.matrix);
  const pos = s.geometry.attributes.position;
  const idx = s.geometry.index;
  const t = new THREE.Triangle();
  const box = new THREE.Box3();
  const g = new THREE.Vector3();
  const p = new THREE.Vector3();
  const hit = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
  const within = (q: THREE.Vector3) => !!bvh.closestPointToPoint(q, hit, 0, GAP);
  let area = 0;
  const n = idx ? idx.count : pos.count;
  for (let k = 0; k + 2 < n; k += 3) {
    const [a, b, c] = idx ? [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)] : [k, k + 1, k + 2];
    t.a.fromBufferAttribute(pos, a).applyMatrix4(toOther);
    t.b.fromBufferAttribute(pos, b).applyMatrix4(toOther);
    t.c.fromBufferAttribute(pos, c).applyMatrix4(toOther);
    if (!near.intersectsBox(box.setFromPoints([t.a, t.b, t.c]))) continue;
    const quarter = t.getArea() / 4;
    if (!quarter) continue;
    t.getMidpoint(g);
    if (within(g)) area += quarter;
    for (const v of [t.a, t.b, t.c]) if (within(p.copy(g).add(v).multiplyScalar(0.5))) area += quarter;
  }
  return area;
}

// Groups of parts that touch each other; every group but the biggest is "not attached".
export function floating(list: Inst[], boxes: THREE.Box3[], touching: [number, number][]): DesignFinding[] {
  const parent = list.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (const [i, j] of touching) parent[root(i)] = root(j);
  const groups = new Map<number, number[]>();
  list.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]));
  const size = (g: number[]) => g.reduce((s, i) => s + boxes[i].getSize(new THREE.Vector3()).length(), 0);
  const all = [...groups.values()].sort((a, b) => size(b) - size(a));
  // Copies of one group (both elevator uprights) are one finding in two places.
  return merge(all.slice(1).map((g) => {
    const keys = [...new Set(g.map((i) => list[i].key))];
    const names = [...new Set(g.map((i) => list[i].name))];
    const at = boxes[g[0]].getCenter(new THREE.Vector3());
    const who = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
    return {
      id: findingId("floating", keys),
      kind: "floating",
      keys,
      names,
      text: `${who} ${names.length > 1 ? "don't" : "doesn't"} touch the rest of the robot (nothing within 1 mm): not attached, or a gap in the CAD.`,
      at: pt(at),
      level: "warn",
      copies: 1,
    } satisfies DesignFinding;
  }));
}

// Screw diameters the team meets, metric and inch (mm).
const SCREWS = [3, 3.5, 4, 4.17, 4.83, 5, 6, 6.35, 7.94, 8, 9.53, 10, 12, 12.7];

// Two holes off each other by `off`: the thickest screw that still goes through both, and the one
// they look made for (mm). A hole much smaller than the other is taken as tapped: its screw is
// the wider hole's, and has to line up with the thread, so only the wider hole gives.
export function screwThrough(r1: number, r2: number, off: number): { most: number; wants: number } {
  const [small, wide] = [Math.min(r1, r2) * 2000, Math.max(r1, r2) * 2000];
  const tapped = small < wide * 0.93;
  const room = (tapped ? wide : small) - 0.05; // a hole reads a hair small from its flat pieces
  const wants = room > 13 ? room : SCREWS.reduce((a, d) => (d <= room ? d : a), Math.min(room, SCREWS[0]));
  const most = tapped ? wide - off * 2000 : Math.min(small, (small + wide) / 2 - off * 1000);
  return { most, wants };
}

// Holes in two touching parts that should be one hole but are slightly apart.
export function holeOffsets(list: Inst[], touching: [number, number][]): DesignFinding[] {
  const out: DesignFinding[] = [];
  // Holes a screw goes through: a whole circle, not a fillet or a slot's end, and not a bearing's bore.
  const holes = (i: number) => cylinders(list[i].geometry).filter((c) => c.hole && c.r > 1.2e-3 && c.r < 0.0085 && c.area > 0.9 * 2 * Math.PI * c.r * lengthOf(c)).map((c) => worldCyl(c, list[i].matrix));
  const cache = new Map<number, Cyl[]>();
  const of = (i: number) => cache.get(i) ?? (cache.set(i, holes(i)), cache.get(i)!);
  for (const [i, j] of touching) {
    if (isConnector(list[i].name) || isConnector(list[j].name)) continue;
    const A = of(i);
    const B = of(j);
    if (!A.length || !B.length) continue;
    for (const h of A) {
      for (const k of B) {
        const ratio = h.r / k.r;
        if (ratio < 0.6 || ratio > 1.67) continue;
        const off = axisOffset(h, k);
        if (!(off > 1.5e-4 && off < 0.8 * Math.min(h.r, k.r))) continue;
        // End to end along the axis (stacked parts), not just parallel somewhere.
        const [lo, hi] = along(h, k);
        const len = lengthOf(h);
        if (lo > len + GAP || hi < -GAP) continue;
        const [x, y] = list[i].key < list[j].key ? [list[i], list[j]] : [list[j], list[i]];
        const { most, wants } = screwThrough(h.r, k.r, off);
        const fits = most >= wants;
        const at = h.a.clone().add(h.b).multiplyScalar(0.5);
        out.push({
          id: findingId("hole-offset", [x.key, y.key], `${Math.round(h.r * 2e4)}`),
          kind: "hole-offset",
          keys: [x.key, y.key],
          names: [x.name, y.name],
          text: `The ${dia(h.r)} hole in ${list[i].name} and the ${dia(k.r)} hole in ${list[j].name} are ${mm(off)} mm off each other: ${fits ? `a Ø${wants.toFixed(1)} screw still goes through both` : `a Ø${wants.toFixed(1)} screw won't go through both, at most Ø${Math.max(0, most).toFixed(1)}`}.`,
          at: pt(at),
          level: fits ? "info" : "warn",
          copies: 1,
        });
      }
    }
  }
  return merge(out);
}

// A screw's shaft, head and which way it goes in, from its round faces.
export type Screw = { i: number; d: number; head: Cyl | null; shaft: Cyl; from: THREE.Vector3; dir: THREE.Vector3; len: number };

// The size a screw's name gives ("M5 x 12", "#10-32", 1/4-20), in metres.
const INCH: Record<string, number> = { "4": 2.84, "6": 3.51, "8": 4.17, "10": 4.83 }; // number sizes, mm
export function nominalOf(name: string): number | null {
  const m = /\bM(\d+(?:\.\d+)?)(?![\d.])/i.exec(name);
  if (m) return Number(m[1]) / 1000;
  const n = /(?:#|\b)(4|6|8|10)-(?:24|32|40)\b/.exec(name);
  if (n) return INCH[n[1]] / 1000;
  return /1\/4"?\s*-\s*20/.test(name) ? 6.35e-3 : null;
}

export function screwOf(list: Inst[], i: number): Screw | null {
  const outer = cylinders(list[i].geometry).filter((c) => !c.hole);
  if (!outer.length) return null;
  const longest = (l: Cyl[]) => l.reduce((a, b) => (lengthOf(b) > lengthOf(a) ? b : a));
  const d = nominalOf(list[i].name);
  // A short cap screw's head is longer than its shaft: the name's size says which one is the shaft.
  const sized = d ? outer.filter((c) => Math.abs(c.r * 2 - d) < d * 0.12) : [];
  const shaft = longest(sized.length ? sized : outer);
  // Only the head is round enough to read (an M5 x 5 cap screw): the name gives the shaft's size.
  const onlyHead = !!d && !sized.length && shaft.r * 2 > d * 1.3;
  const R = onlyHead ? d / 2 : shaft.r;
  // Its whole shape along its axis: the head is where it's wider than the shaft (a cap's cylinder, a
  // button's dome, a flat head's cone), the tip its other end (past the thread's chamfer).
  const axis = axisOf(shaft);
  const pos = list[i].geometry.attributes.position.array;
  const v = new THREE.Vector3();
  let lo = Infinity, hi = -Infinity, wLo = Infinity, wHi = -Infinity, wide = 0;
  for (let k = 0; k < pos.length; k += 3) {
    v.fromArray(pos, k).sub(shaft.a);
    const x = v.dot(axis);
    const r = v.addScaledVector(axis, -x).length();
    lo = Math.min(lo, x); hi = Math.max(hi, x);
    if (r > R * 1.2) { wLo = Math.min(wLo, x); wHi = Math.max(wHi, x); wide = Math.max(wide, r); }
  }
  const at = (x: number) => shaft.a.clone().addScaledVector(axis, x).applyMatrix4(list[i].matrix);
  const w = worldCyl(shaft, list[i].matrix);
  if (!wide) return { i, d: R * 2, head: null, shaft: w, from: w.a.clone(), dir: axisOf(w), len: lengthOf(w) };
  const up = hi - wHi < wLo - lo; // the head is at the far end
  const from = at(onlyHead ? (up ? wLo : wHi) : up ? Math.max(wLo, lengthOf(shaft)) : Math.min(wHi, 0));
  const tip = at(up ? lo : hi);
  const head: Cyl = { r: wide, a: at(wLo), b: at(wHi), hole: false, area: 0 };
  return { i, d: R * 2, head, shaft: w, from, dir: tip.clone().sub(from).normalize(), len: from.distanceTo(tip) };
}

// Whether a part is a round, or a hex bar at least as long as it's wide, with the screw up its middle.
export function roundAbout(it: Inst, s: Screw): boolean {
  const inv = it.matrix.clone().invert();
  const o = s.from.clone().applyMatrix4(inv);
  const axis = s.dir.clone().transformDirection(inv);
  const e1 = new THREE.Vector3(...(Math.abs(axis.x) < 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(axis).normalize();
  const e2 = axis.clone().cross(e1);
  // How far it reaches from the axis, every 7.5° round it: a circle reaches the same everywhere, a hex
  // up to 15% more at its corners.
  const reach = new Array<number>(48).fill(-Infinity);
  const dirs = reach.map((_, k) => [Math.cos((k * Math.PI) / 24), Math.sin((k * Math.PI) / 24)]);
  const pos = it.geometry.attributes.position.array;
  let lo = Infinity, hi = -Infinity;
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.length; k += 3) {
    v.fromArray(pos, k).sub(o);
    const [x, y, z] = [v.dot(e1), v.dot(e2), v.dot(axis)];
    lo = Math.min(lo, z); hi = Math.max(hi, z);
    dirs.forEach(([c, d], i) => { reach[i] = Math.max(reach[i], x * c + y * d); });
  }
  const [most, least] = [Math.max(...reach), Math.min(...reach)];
  if (!(least > 0)) return false;
  return most < least * 1.05 || (most < least * 1.17 && hi - lo > least * 2);
}

// The holes on a screw's axis, in the parts round it: where along the screw (from under the head).
export type OnScrew = { j: number; lo: number; hi: number; r: number; nut: boolean; washer: boolean };
export function holesOn(list: Inst[], boxes: THREE.Box3[], s: Screw): OnScrew[] {
  const tip = s.from.clone().addScaledVector(s.dir, s.len);
  const segBox = new THREE.Box3().expandByPoint(s.from).expandByPoint(tip).expandByScalar(s.d / 2 + GAP);
  const on: OnScrew[] = [];
  for (let j = 0; j < list.length; j++) {
    if (j === s.i || !boxes[j].intersectsBox(segBox) || isConnector(list[j].name)) continue;
    for (const c of cylinders(list[j].geometry)) {
      if (!c.hole) continue;
      const h = worldCyl(c, list[j].matrix);
      if (axisOffset(s.shaft, h) > Math.max(3e-4, s.d * 0.06)) continue;
      const u = h.a.clone().sub(s.from).dot(s.dir);
      const w = h.b.clone().sub(s.from).dot(s.dir);
      const lo = Math.min(u, w);
      const hi = Math.max(u, w);
      if (hi < -GAP || lo > s.len + GAP) continue;
      on.push({ j, lo, hi, r: h.r, nut: NUT.test(list[j].name), washer: WASHER.test(list[j].name) });
    }
  }
  return on;
}
// Whether the screw goes through this hole as a screw does, and not down a bore far wider than it.
export const goesThrough = (h: OnScrew, s: Screw) => h.lo < s.len && h.hi > 0 && h.r * 2 < s.d * 1.6;

// Every screw against the holes it goes through, and which parts each screw holds together.
// `held`: each pair of parts (list indexes) screws or rivets hold together, and how many (Suggest in
// the Naming panel reads it, plan/part-naming.md).
export function screwChecks(list: Inst[], boxes: THREE.Box3[]): { findings: DesignFinding[]; screws: Screw[]; held: { a: number; b: number; screws: number }[] } {
  const out: DesignFinding[] = [];
  const screws: Screw[] = [];
  const joints = new Map<string, { a: number; b: number; screws: number; at: THREE.Vector3; by: Screw }>();
  for (let i = 0; i < list.length; i++) {
    if (!isConnector(list[i].name)) continue;
    const s = screwOf(list, i);
    if (!s) continue;
    const rivet = RIVET.test(list[i].name);
    if (!rivet) screws.push(s);
    const on = holesOn(list, boxes, s).filter((h) => !h.washer);
    if (!on.length) continue;
    const name = list[i].name;
    const at = (x: number) => pt(s.from.clone().addScaledVector(s.dir, x));
    const add = (code: string, j: number, text: string, where: number, level: "warn" | "info" = "warn") => {
      const keys = [list[i].key, list[j].key];
      out.push({ id: findingId(code, keys), kind: code === "hole-size" ? "hole-size" : "screw-length", keys, names: [name, list[j].name], text, at: at(where), level, copies: 1 });
    };
    if (!rivet) {
      for (const h of on) {
        if (h.nut) continue;
        const q = (h.r * 2) / s.d;
        if (q < 0.72) add("hole-size", h.j, `The ${dia(h.r)} hole in ${list[h.j].name} is smaller than the ${dia(s.d / 2)} screw (${name}).`, (h.lo + h.hi) / 2);
        else if (q > 1.2 && q < 2 && (!s.head || s.head.r > h.r) && h.lo < s.len - GAP)
          add("hole-size", h.j, `The ${dia(h.r)} hole in ${list[h.j].name} is loose for the ${dia(s.d / 2)} screw (${name}): a clearance hole is about ${dia((s.d * 1.06) / 2)}–${dia((s.d * 1.13) / 2)}.`, (h.lo + h.hi) / 2, "info");
      }
      // A blind hole the screw is longer than: it bottoms out before it clamps, or pushes on what's behind.
      for (const h of on) {
        if (h.nut || (h.r * 2) / s.d >= 1.6 || s.len < h.hi + 2e-4 || h.hi < 1e-3) continue;
        const inv = list[h.j].matrix.clone().invert();
        const ray = new THREE.Ray(s.from.clone().addScaledVector(s.dir, (Math.max(h.lo, 0) + h.hi) / 2), s.dir.clone()).applyMatrix4(inv);
        const hit = (list[h.j].geometry.boundsTree as MeshBVH).raycastFirst(ray, THREE.DoubleSide);
        if (!hit || hit.distance - (h.hi - (Math.max(h.lo, 0) + h.hi) / 2) > h.r * 1.5) continue; // open, or a wider hole goes on
        add("screw-bottoms", h.j, `${name} is ${mm(s.len - h.hi)} mm longer than the blind hole in ${list[h.j].name}: it hits the bottom before it clamps.`, h.hi);
      }
      // The far end: a nut, a tapped hole, or nothing.
      const nut = on.filter((h) => h.nut).sort((a, b) => b.hi - a.hi)[0];
      const tapped = on.filter((h) => !h.nut && (h.r * 2) / s.d >= 0.72 && (h.r * 2) / s.d < 0.97);
      const end = Math.max(...on.map((h) => h.hi));
      if (nut) {
        if (s.len < nut.hi - 3e-4) add("screw-short", nut.j, `${name} is ${mm(nut.hi - s.len)} mm too short to go through its nut.`, s.len);
      } else if (tapped.length) {
        const t = tapped.sort((a, b) => b.hi - a.hi)[0];
        const grip = Math.min(t.hi, s.len) - Math.max(t.lo, 0);
        if (grip < 0.8 * s.d) add("screw-thread", t.j, `${name} has only ${mm(Math.max(0, grip))} mm of thread in ${list[t.j].name}: aim for at least ${mm(s.d)} mm (its diameter).`, s.len, "info");
      }
      if (s.len - end > Math.max(0.015, 3 * s.d)) {
        const last = on.find((h) => h.hi === end)!;
        add("screw-long", last.j, `${name} sticks out ${mm(s.len - end)} mm past ${list[last.j].name}.`, s.len, "info");
      }
    }
    // The parts it holds together (not round ones that sit on a screw by design).
    const held = [...new Set(on.filter((h) => !h.nut && goesThrough(h, s) && !ROUND.test(list[h.j].name)).map((h) => h.j))];
    for (let x = 0; x < held.length; x++) {
      for (let y = x + 1; y < held.length; y++) {
        const [a, b] = held[x] < held[y] ? [held[x], held[y]] : [held[y], held[x]];
        const k = `${a}|${b}`;
        const was = joints.get(k);
        if (was) was.screws++;
        else joints.set(k, { a, b, screws: 1, at: s.from.clone(), by: s });
      }
    }
  }
  for (const jn of joints.values()) {
    if (jn.screws !== 1) continue;
    const A = list[jn.a];
    const B = list[jn.b];
    if (A.key === B.key) continue;
    // A standoff with a part-code name: turning about its own screw changes nothing.
    if (roundAbout(A, jn.by) || roundAbout(B, jn.by)) continue;
    const keys = [A.key, B.key].sort();
    out.push({
      id: findingId("one-screw", keys),
      kind: "one-screw",
      keys,
      names: [A.name, B.name],
      text: `${A.name} is held to ${B.name} by one screw: it can turn about it unless something else stops it.`,
      at: pt(jn.at),
      level: "info",
      copies: 1,
    });
  }
  return { findings: merge(out), screws, held: [...joints.values()].map(({ a, b, screws }) => ({ a, b, screws })) };
}

// One finding per id, counting the places it happens.
export function merge(list: DesignFinding[]): DesignFinding[] {
  const by = new Map<string, DesignFinding>();
  for (const f of list) {
    const was = by.get(f.id);
    if (was) was.copies++;
    else by.set(f.id, { ...f });
  }
  return [...by.values()];
}

