// A system's assembly steps as Claude drafts them (.claude/skills/assembly-steps, Harel 2026-12-25):
// `steps.json` in the system's folder says them in words and part numbers; this works out the copies,
// cameras, ways in and label points from the 3D, checks they can be built, draws them, and sends them
// as drafts only the CAD Team sees.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { contacts, isConnector, screwOf, worldBoxes } from "../../src/lib/check/connections";
import { makeBuild, wayName, WAYS, type BuildStep, type StepIssue } from "../../src/lib/assembly/check";
import { ALL_NEW, flipScene, inTurn, marksOf, MAX_SHOTS, newShot, offsetAt, projector, sceneOf, type CutAxis, type Scene, type ShotCut, type StepFlip, type StepShot, type V3, type Words } from "../../src/lib/assembly/guide";
import type { StepCamera } from "../../src/db/schema";
import { call } from "./client";
import { planNeeds, showNeeds, type PlanStep } from "./needs";
import { orderNotes } from "./order";
import { fill, flatten, layer, number, png, VIEWS } from "./draw";
import type { Copy, System } from "./system";

type Sel = string | number;
type Say = string | Partial<Words>;
type ShotIn = {
  text: Say;
  from?: string | V3; // where you look from: a view's name, or [x, y, z] in Onshape's axes; left out: where the new parts show best
  camera?: StepCamera; // as it is on the page (`pull`); take it out to look from somewhere else
  zoom?: number; // 2: twice as close
  frame?: Sel[]; // what fills the picture; the new parts when left out
  slide?: { parts?: Sel[]; from?: string | V3; by?: number; path?: V3[] }[] | "auto"; // parts going in; "auto": all of the step's, the way that is free
  cut?: ShotCut | null;
  turn?: boolean; // the build is turned over first: the film swings round and says so; look from the other side
  clear?: Sel[]; // see-through
  hide?: Sel[];
  labels?: { part: Sel; text: Say; at?: V3; d?: [number, number] }[];
};
type StepIn = {
  id: string; // your own name for it, kept: sending again changes the same draft
  sub?: string; // this step is a sub-assembly with this name, made of `parts`
  in?: string; // the sub-assembly it is built in; left out: the system's own column
  parts: Sel[];
  title?: Say;
  bring?: string[]; // earlier steps brought in whole, by id
  shots?: ShotIn[];
  tools?: string[];
  check?: Say;
  warn?: Say; // Watch out: the one costly mistake easy to make here
  why?: Say; // Why now: one line, when the order isn't plain
  job?: Say; // in the system's own column: what it is part of, what one pair takes to one bench
  needs?: string[] | "all"; // ids of the steps it waits for, only to correct what the 3D says; "all": everything before it
  flip?: { part: Sel; axis: CutAxis; from?: string | V3; camera?: StepCamera; zoom?: number; cut?: ShotCut | null; ok: Say; bad: Say };
};
type File = { ai_name: string; steps: StepIn[] };
type Step = StepIn & { name: string; column: string; items: string[]; copies: Copy[]; loose: string[]; shotsOut: StepShot[]; flipOut: StepFlip | null };

const words = (s: Say | undefined): Words => (typeof s === "string" ? { en: s, he: "" } : { en: s?.en ?? "", he: s?.he ?? "" });
const keyOf = (sys: System, n: number) => sys.parts[n - 1].key ?? sys.parts[n - 1].id;
const uniq = <T>(list: T[]) => [...new Set(list)];

// ---------- Which copies ----------

// 3 = every copy of part 3; 3#2 = its second copy; 3#1-4,7; 3@5 = the copies of 3 that touch part 5
// (3@5#1: its first copy; 3@5+6: both).
export async function picker(sys: System) {
  const at = new Map(sys.insts.map((c, i) => [c, i]));
  const near = new Map<number, Set<number>>();
  for (const [a, b] of await contacts(sys.insts, worldBoxes(sys.insts))) {
    (near.get(a) ?? near.set(a, new Set()).get(a)!).add(b);
    (near.get(b) ?? near.set(b, new Set()).get(b)!).add(a);
  }
  const touching = (c: Copy) => [...(near.get(at.get(c)!) ?? [])].map((i) => sys.insts[i]);
  const range = (s: string) => new Set(s.split(",").flatMap((r) => {
    const [a, b = a] = r.split("-").map(Number);
    if (!(a > 0) || !(b >= a)) throw new Error(`"${s}" isn't a list of copies.`);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }));
  const copies = (sel: Sel): Copy[] => {
    const m = /^(\d+)(?:#([\d,-]+))?(?:@([\d#,+-]+))?$/.exec(String(sel).replace(/\s/g, ""));
    if (!m) throw new Error(`"${sel}" isn't a part: use 3, 3#2, 3#1-4 or 3@5.`);
    const n = Number(m[1]);
    if (!sys.parts[n - 1]) throw new Error(`There's no part #${n}.`);
    let list = sys.insts.filter((c) => c.n === n);
    if (m[2]) {
      const want = range(m[2]);
      list = list.filter((c) => want.has(c.k));
    }
    for (const other of m[3]?.split("+") ?? []) {
      const near = new Set(copies(other));
      list = list.filter((c) => touching(c).some((t) => near.has(t)));
    }
    if (!list.length && (m[2] || m[3])) throw new Error(`"${sel}" is no copy at all.`);
    return list;
  };
  // As the app keeps them: a part whole when every copy is taken, else copy by copy.
  const items = (sels: Sel[]) => {
    const got = new Map<number, Set<Copy>>();
    const loose: string[] = [];
    for (const s of sels) {
      const list = copies(s);
      const n = Number.parseInt(String(s), 10);
      if (!list.length) loose.push(keyOf(sys, n)); // not placed in the 3D
      for (const c of list) (got.get(c.n) ?? got.set(c.n, new Set()).get(c.n)!).add(c);
    }
    const out = [...got].flatMap(([n, set]) => {
      if (set.size === sys.insts.filter((c) => c.n === n).length) return [keyOf(sys, n)];
      if ([...set].some((c) => c.item.includes("#?"))) throw new Error(`The kept 3D model is too old to tell copies of #${n} apart. Ask Harel to run Update BOM with "Update 3D views" on, then read the system again.`);
      return [...set].map((c) => c.item);
    });
    return { items: [...out, ...loose], copies: [...got.values()].flatMap((s) => [...s]), loose };
  };
  return { copies, items, touching };
}

// What every copy touches, and what each screw goes through: how to tell copies apart in steps.json.
export async function showCopies(sys: System, only: number[]) {
  const pick = await picker(sys);
  const boxes = worldBoxes(sys.insts);
  sys.parts.forEach((p, i) => {
    const n = i + 1;
    const list = sys.insts.filter((c) => c.n === n);
    if ((only.length && !only.includes(n)) || (!only.length && list.length < 2 && !isConnector(p.title))) return;
    console.log(`#${n} ${sys.name(n)}: ${list.length ? `${list.length} in the 3D` : "NOT in the 3D"}`);
    // Copies that touch the same things, on one line.
    const same = new Map<string, Copy[]>();
    for (const c of list) {
      const by = uniq(pick.touching(c).map((t) => `#${t.n}${sys.insts.filter((x) => x.n === t.n).length > 1 ? `#${t.k}` : ""}`)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
      const s = isConnector(c.name) ? screwOf(sys.insts, sys.insts.indexOf(c)) : null;
      const text = `touches ${by.slice(0, 14).join(" ") || "nothing"}${by.length > 14 ? ` and ${by.length - 14} more` : ""}${s ? `; goes in from ${wayName(s.dir.clone().negate().toArray() as V3)}` : ""}`;
      same.set(text, [...(same.get(text) ?? []), c]);
    }
    for (const [text, cs] of same) {
      const m = boxes[sys.insts.indexOf(cs[0])].getCenter(new THREE.Vector3()).multiplyScalar(1000);
      console.log(`   ${cs.map((c) => `${n}#${c.k}`).join(" ")}: ${text}; at ${m.toArray().map((x) => x.toFixed(0)).join(", ")}`);
    }
  });
}

// ---------- Cameras and ways in ----------

const view = (from: string | V3): THREE.Vector3 => {
  if (typeof from !== "string") return new THREE.Vector3(...from).normalize();
  const v = VIEWS[from];
  if (!v) throw new Error(`No view "${from}". Views: ${Object.keys(VIEWS).join(", ")}, or [x, y, z].`);
  return new THREE.Vector3(...v[0]).normalize().negate();
};
// The views tried when none is asked for: from above first, then from below.
const TURNS: (string | V3)[] = ["iso", "iso2", "iso3", [-1, 1, 0.8], [1, -1, -0.8], [-1, -1, -0.8], [1, 1, -0.8], [-1, 1, -0.8]];
const mm = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 1e5) / 100) as V3;

// The picture's axes for a direction you look from: the same as the app's (guide.ts projector).
function basis(from: THREE.Vector3) {
  const look = from.clone().negate();
  const up0 = Math.abs(from.z) > 1 - 1e-6 ? new THREE.Vector3(0, Math.sign(from.z), 0) : new THREE.Vector3(0, 0, 1);
  const right = look.clone().cross(up0).normalize();
  return { look, right, up: right.clone().cross(look) };
}

function cameraFor(from: THREE.Vector3, boxes: THREE.Box3[], zoom: number): StepCamera {
  const { right, up } = basis(from);
  const [r, u] = [new THREE.Box2(), new THREE.Box2()];
  const all = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const b of boxes) {
    all.union(b);
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
      r.expandByPoint(new THREE.Vector2(p.dot(right), 0));
      u.expandByPoint(new THREE.Vector2(p.dot(up), 0));
    }
  }
  const c = all.getCenter(new THREE.Vector3());
  c.addScaledVector(right, (r.min.x + r.max.x) / 2 - c.dot(right)).addScaledVector(up, (u.min.x + u.max.x) / 2 - c.dot(up));
  const half = Math.max(0.03, ((u.max.x - u.min.x) / 2) * 1.3, ((r.max.x - r.min.x) / 2 / 1.6) * 1.3) / zoom;
  // The app's scene has Y up.
  const scene = (v: THREE.Vector3): V3 => [v.x, v.z, -v.y].map((n) => Math.round(n * 1e5) / 1e5) as V3;
  return { target: scene(c), dir: scene(from), half, projection: "ortho" };
}

// ---------- Drawing one picture ----------

const NEW = 0xf58231;
const OLD = 0xb9bfc8;
const [W, H] = [640, 400];
type Drawn = { rgb: Uint8Array; seen: number }; // seen: how much of the new parts isn't behind something, 0..1

function drawScene(sys: System, scene: Scene, own: Set<string>, size = 1, quick = false): Drawn {
  const S = quick ? 1 : 2;
  const [w, h] = quick ? [160, 100] : [W * size, H * size];
  const cam = scene.camera!;
  const from = new THREE.Vector3(cam.dir[0], -cam.dir[2], cam.dir[1]).normalize();
  const { look, right, up } = basis(from);
  const target = new THREE.Vector3(cam.target[0], -cam.target[2], cam.target[1]);
  const scale = (h * S) / 2 / cam.half;
  const at = { W: w * S, H: h * S, scale, ox: (w * S) / 2 - target.dot(right) * scale, oy: (h * S) / 2 + target.dot(up) * scale };
  const c = scene.cut;
  const k = c && { x: 0, y: 1, z: 2 }[c.axis];
  const cut = c ? (r: number, u: number, z: number) => (r * right.getComponent(k!) + u * up.getComponent(k!) + z * look.getComponent(k!)) * 1000 > c.at !== c.flip : undefined;
  const hidden = new Set(scene.hidden);
  const clear = new Set(scene.clear);
  const shown = sys.insts.filter((x) => !hidden.has(x.item));
  const [solid, mine, glass] = [layer(at.W * at.H), layer(at.W * at.H), layer(at.W * at.H)];
  shown.forEach((x, i) => {
    const move = scene.moves.find((m) => m.keys.includes(x.item));
    const matrix = x.matrix.clone();
    if (scene.turned?.key === x.item) {
      const box = new THREE.Box3().setFromBufferAttribute(x.geometry.attributes.position as THREE.BufferAttribute).getCenter(new THREE.Vector3());
      const axis = new THREE.Vector3(+(scene.turned.axis === "x"), +(scene.turned.axis === "y"), +(scene.turned.axis === "z"));
      matrix.multiply(new THREE.Matrix4().makeTranslation(box)).multiply(new THREE.Matrix4().makeRotationAxis(axis, Math.PI)).multiply(new THREE.Matrix4().makeTranslation(box.negate()));
    }
    if (move) matrix.premultiply(new THREE.Matrix4().makeTranslation(new THREE.Vector3(...offsetAt(move, "still")).divideScalar(1000)));
    fill(flatten(x.geometry, matrix, right, up, look), x.geometry.index!.array, i, clear.has(x.item) ? [glass] : own.has(x.item) ? [solid, mine] : [solid], { ...at, cut });
  });
  let [all, front] = [0, 0];
  for (let i = 0; i < mine.id.length; i++) if (mine.id[i] >= 0) {
      all++;
      if (solid.id[i] === mine.id[i]) front++;
    }
  const rgb = new Uint8Array(w * h * 3).fill(255);
  if (!quick) {
    const colour = (l: typeof solid, i: number, x: number) => {
      const id = l.id[i];
      const rgb = own.has(shown[id].item) ? NEW : OLD;
      const edge = [x + 1 < at.W ? i + 1 : i, i + at.W < l.id.length ? i + at.W : i].some((j) => l.id[j] !== id || Math.abs(l.z[j] - l.z[i]) > 6e-3 || Math.abs(l.shade[j] - l.shade[i]) > 28);
      const s = (l.shade[i] / 255) * (edge ? 0.35 : 1);
      return [((rgb >> 16) & 255) * s, ((rgb >> 8) & 255) * s, (rgb & 255) * s];
    };
    const big = new Float32Array(at.W * at.H * 3).fill(255);
    for (let i = 0; i < solid.id.length; i++) {
      let p = solid.id[i] >= 0 ? colour(solid, i, i % at.W) : null;
      if (glass.id[i] >= 0 && glass.z[i] < solid.z[i]) p = colour(glass, i, i % at.W).map((v, j) => v * 0.25 + (p?.[j] ?? 255) * 0.75);
      if (p) big.set(p, i * 3);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < 3; j++) {
      const i = (y * S * at.W + x * S) * 3 + j;
      rgb[(y * w + x) * 3 + j] = (big[i] + big[i + 3] + big[i + at.W * 3] + big[i + at.W * 3 + 3]) / 4;
    }
    // Arrows and labels where the app draws them; a label is its number, said in the list beside.
    const line = (a: [number, number], b: [number, number], c: number[]) => {
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
      for (let i = 0; i <= n; i++) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) {
        const [x, y] = [Math.round(a[0] + ((b[0] - a[0]) * i) / n) + dx, Math.round(a[1] + ((b[1] - a[1]) * i) / n) + dy];
        if (x >= 0 && y >= 0 && x < w && y < h) rgb.set(c, (y * w + x) * 3);
      }
    };
    const marks = marksOf(scene, "still", projector(cam, w, h), w, h, 14, (t) => t.length * 7.7);
    for (const { points } of marks.arrows) {
      points.slice(1).forEach((p, i) => line(points[i], p, [20, 70, 200]));
      const [a, b] = points.slice(-2);
      const t = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (const d of [0.5, -0.5]) line(b, [b[0] - 12 * Math.cos(t + d), b[1] - 12 * Math.sin(t + d)], [20, 70, 200]);
    }
    for (const l of marks.labels) {
      line([l.x, l.y], [l.bx + l.bw / 2, l.by + l.bh / 2], [200, 0, 60]);
      number(rgb, w, h, l.n + 1, l.bx + l.bw / 2 - 6, l.by + l.bh / 2 - 10);
    }
  }
  return { rgb, seen: all ? front / all : 1 };
}

// ---------- steps.json → what the app keeps ----------

async function build(sys: System) {
  const file = JSON.parse(readFileSync(join(sys.dir, "steps.json"), "utf8")) as File;
  const pick = await picker(sys);
  const index = new Map(sys.insts.map((c, i) => [c, i]));
  const nums = (list: Copy[]) => list.map((c) => index.get(c)!);
  const world = makeBuild(sys.insts);
  const notes: string[] = [];
  const steps: Step[] = [];
  const all = sys.insts.map((c) => c.item);
  const ids = new Set<string>();
  const counts = new Map<string, number>();
  for (const s of file.steps) {
    if (!s.id || ids.has(s.id)) throw new Error(`Every step needs an id of its own ("${s.id}").`);
    ids.add(s.id);
    if (s.sub && s.in) throw new Error(`${s.id}: a sub-assembly goes in the system's own column.`);
    if (s.in && !file.steps.some((x) => x.sub === s.in)) throw new Error(`${s.id}: no sub-assembly called "${s.in}" here.`);
    if ((s.shots?.length ?? 0) > MAX_SHOTS) throw new Error(`${s.id}: at most ${MAX_SHOTS} pictures.`);
    const column = s.in ?? "";
    const n = (counts.get(column) ?? 0) + 1;
    counts.set(column, n);
    const { items, copies, loose } = pick.items(s.parts);
    const name = `${s.in ? `${s.in} ` : ""}${n} "${s.sub ?? words(s.title).en}" (${s.id})`;
    const before = steps.filter((x) => x.column === column);
    const there = before.flatMap((x) => x.copies).filter((c) => !copies.includes(c));
    const step: Step = { ...s, name, column, items, copies, loose, shotsOut: [], flipOut: null };
    const boxes = (list: Copy[]) => list.map((c) => world.boxes[index.get(c)!].clone());

    const scene = (shots: StepShot[], i: number) => sceneOf(all, before.flatMap((x) => x.items), items, shots, i, "en");
    const own = new Set(copies.map((c) => c.item));
    const landed = new Set<Copy>(); // in place already: slid in in an earlier picture of this step
    for (const x of s.shots ?? []) {
      const slides = x.slide === "auto" ? [{}] : (x.slide ?? []);
      const moves = slides.map((m) => {
        const mine = m.parts ? pick.items(m.parts).copies : copies;
        if (mine.some((c) => !copies.includes(c))) throw new Error(`${name}: a part slides in that isn't one of the step's.`);
        const waiting = copies.filter((c) => !mine.includes(c) && !landed.has(c) && slides.some((o) => o !== m && o.parts && pick.items(o.parts).copies.includes(c)));
        const obstacles = [...there, ...copies.filter((c) => !mine.includes(c) && !waiting.includes(c))];
        const box = boxes(mine).reduce((a, b) => a.union(b), new THREE.Box3());
        let path = m.path;
        if (!path) {
          const free = m.from && m.from !== "auto" ? null : world.waysOut(nums(mine), nums(obstacles))[0].way;
          const way = new THREE.Vector3(...(free ?? (typeof m.from === "string" ? (WAYS[m.from] ?? fail(`${name}: slides come from ${Object.keys(WAYS).join(", ")}, "auto" or [x, y, z].`)) : m.from!))).normalize();
          const size = box.getSize(new THREE.Vector3());
          const by = m.by ?? Math.min(250, Math.max(40, (Math.abs(way.x) * size.x + Math.abs(way.y) * size.y + Math.abs(way.z) * size.z) * 1200 + 20));
          path = [way.multiplyScalar(by).toArray().map((v) => Math.round(v)) as V3];
        }
        for (const c of mine) landed.add(c);
        const mids = mine.slice(0, 3).map((c) => mm(world.boxes[index.get(c)!].getCenter(new THREE.Vector3())));
        return { items: m.parts ? pick.items(m.parts).items : [ALL_NEW], path, start: 0, end: 1, at: mids };
      });
      const labels = (x.labels ?? []).map((l, i) => {
        const c = pick.copies(l.part)[0] ?? fail(`${name}: a label's part isn't in the 3D.`);
        return { item: c.item.includes("#?") ? keyOf(sys, c.n) : c.item, at: l.at ?? mm(world.boxes[index.get(c)!].getCenter(new THREE.Vector3())), d: l.d ?? ([i % 2 ? -70 : 70, -50 - 20 * Math.floor(i / 2)] as [number, number]), text: words(l.text) };
      });
      const shot: StepShot = { ...newShot(null), text: words(x.text), moves: inTurn(moves), cut: x.cut ?? null, ...(x.turn && { turn: true }), clear: pick.items(x.clear ?? []).items, hidden: pick.items(x.hide ?? []).items, labels };
      // What fills the picture: the new parts, with where they come from.
      const focus = x.frame ? pick.items(x.frame).copies : copies.length ? copies : there;
      const frame = boxes(focus);
      moves.forEach((m, i) => {
        const mine = slides[i].parts ? pick.items(slides[i].parts!).copies : copies;
        const off = new THREE.Vector3(...m.path[0]).multiplyScalar(0.0008);
        if (!x.frame) frame.push(...boxes(mine).map((b) => b.translate(off)));
      });
      if (!frame.length && !x.camera) throw new Error(`${name}: nothing to show.`);
      step.shotsOut.push(shot);
      const i = step.shotsOut.length - 1;
      if (x.camera) {
        shot.camera = x.camera;
        continue;
      }
      const seenFrom = (from: string | V3) => {
        shot.camera = cameraFor(view(from), frame, x.zoom ?? 1);
        return drawScene(sys, scene(step.shotsOut, i), own, 1, true).seen;
      };
      // The same way round as the picture before when that shows enough: a jumping view confuses.
      const last = i ? step.shotsOut[i - 1].camera : before.at(-1)?.shotsOut.at(-1)?.camera;
      const tries: (string | V3)[] = x.from ? [x.from] : [...(last ? [[last.dir[0], -last.dir[2], last.dir[1]] as V3] : []), ...TURNS];
      const scores = tries.map((t, j) => ({ t, s: seenFrom(t) + (j ? 0 : 0.2) }));
      const best = scores.reduce((a, b) => (b.s > a.s + 1e-6 ? b : a));
      const seen = seenFrom(best.t);
      if (copies.length && seen < 0.15) notes.push(`${name}, picture ${i + 1}: only ${Math.round(seen * 100)}% of the new parts can be seen. Another view, "clear", "hide" or "cut".`);
    }
    if (s.flip) {
      const c = pick.copies(s.flip.part)[0] ?? fail(`${name}: the flipped part isn't in the 3D.`);
      const flip = (step.flipOut = { item: c.item, axis: s.flip.axis, camera: null as StepCamera | null, cut: s.flip.cut ?? null, ok: words(s.flip.ok), bad: words(s.flip.bad), okKey: null, badKey: null });
      const seenFrom = (from: string | V3) => {
        flip.camera = cameraFor(view(from), boxes([c]), s.flip!.zoom ?? 1);
        return drawScene(sys, flipScene(all, before.flatMap((x) => x.items), items, flip, false), new Set([c.item]), 1, true).seen;
      };
      if (s.flip.camera) flip.camera = s.flip.camera;
      const best = s.flip.camera ? null : (s.flip.from ? [s.flip.from] : TURNS).map((t) => ({ t, seen: seenFrom(t) })).reduce((a, b) => (b.seen > a.seen + 1e-6 ? b : a));
      if (best && seenFrom(best.t) < 0.3) notes.push(`${name}: the part of the right / wrong picture can hardly be seen. Another view or "cut".`);
    }
    steps.push(step);
  }
  return { file, steps, world, all, notes, nums };
}
function fail(text: string): never {
  throw new Error(text);
}

// ---------- Checks ----------

const BANNED = /torque|loctite|\bn[·.]?m\b|מומנט|לוקטייט/i;
function wordNotes(steps: Step[]): string[] {
  const out: string[] = [];
  for (const s of steps) {
    const say = (w: Words, what: string, max: number) => {
      if (!w.en && !w.he) out.push(`${s.name}: ${what} is empty.`);
      else if (!w.en || !w.he) out.push(`${s.name}: ${what} is missing in ${w.en ? "Hebrew" : "English"}.`);
      if (w.en.length > max) out.push(`${s.name}: ${what} is long (${w.en.length} letters). Say it shorter, or split the picture.`);
      if (BANNED.test(w.en) || BANNED.test(w.he)) out.push(`${s.name}: ${what} says a torque or Loctite. The team doesn't want those.`);
    };
    if (!s.sub) say(words(s.title), "the title", 45);
    if (!s.shotsOut.length && !s.sub) out.push(`${s.name}: no pictures.`);
    s.shotsOut.forEach((x, i) => {
      say(x.text, `picture ${i + 1}'s sentence`, 90);
      for (const l of x.labels) say(l.text, `a label of picture ${i + 1}`, 28);
      if (x.labels.length > 4) out.push(`${s.name}, picture ${i + 1}: ${x.labels.length} labels. Four at most are read.`);
    });
    if (s.check) say(words(s.check), "the check line", 90);
    if (s.warn) say(words(s.warn), "the Watch out line", 110);
    if (s.why) say(words(s.why), "the Why now line", 80);
    const kinds = new Set(s.copies.map((c) => c.n)).size;
    if (!s.sub && kinds > 7) out.push(`${s.name}: ${kinds} different parts in one step. Split it.`);
  }
  return out;
}

type Built = Awaited<ReturnType<typeof build>>;
async function problems(sys: System, { steps, world, notes, nums }: Built): Promise<string[]> {
  // Sub-assemblies are built before they go in; each column on its own bench.
  const order: BuildStep[] = steps.map((s) => ({
    name: s.name,
    column: s.column || sys.system.name,
    adds: nums(s.copies),
    moves: s.shotsOut.flatMap((x) => x.moves.map((m) => ({ copies: nums(m.items.includes(ALL_NEW) ? s.copies : s.copies.filter((c) => m.items.includes(c.item) || m.items.includes(keyOf(sys, c.n)))), path: m.path }))),
  }));
  const written = new Set(steps.map((s) => s.column));
  const issues = await world.check(order, [{ name: sys.system.name, copies: sys.insts.map((_, i) => i) }, ...steps.filter((s) => s.sub && written.has(s.sub)).map((s) => ({ name: s.sub!, copies: nums(s.copies) }))]);
  const label = (i: number) => `#${sys.insts[i].n}`;
  const same = new Map<string, { i: StepIssue; copies: Set<number> }>();
  for (const i of issues) {
    const k = `${i.step}|${i.kind}|${i.kind === "forgotten" || i.kind === "twice" || i.kind === "loose" ? i.text : `${label(i.copies[0])}|${i.by === null ? "" : label(i.by)}`}`;
    const e = same.get(k) ?? same.set(k, { i, copies: new Set() }).get(k)!;
    for (const c of i.copies) e.copies.add(c);
  }
  const out = [...same.values()].map(({ i, copies }) => {
    const by = new Map<number, number[]>();
    for (const c of copies) by.set(sys.insts[c].n, [...(by.get(sys.insts[c].n) ?? []), sys.insts[c].k]);
    const parts = [...by].map(([n, ks]) => `#${n} ${sys.name(n).slice(0, 40)}${ks.length < sys.insts.filter((c) => c.n === n).length ? ` (copies ${ks.sort((a, b) => a - b).join(",")})` : ""}`);
    return `${i.kind.toUpperCase()} ${i.step ? `${i.step}: ` : ""}${parts.slice(0, 12).join("; ")}${parts.length > 12 ? ` and ${parts.length - 12} more` : ""} ${i.by === null ? i.text : i.text.replace(sys.insts[i.by].name, () => `${label(i.by!)} ${sys.insts[i.by!].name}`)}`;
  });
  const used = new Set(steps.flatMap((s) => s.loose));
  const lost = sys.parts.flatMap((p, i) => (sys.insts.some((c) => c.n === i + 1) || used.has(p.key ?? p.id) ? [] : [`#${i + 1} ${p.title}`]));
  if (lost.length) out.push(`FORGOTTEN (not in the 3D, still to go in a step): ${lost.join("; ")}`);
  // Against the order found by taking the 3D apart (order.ts): advice a builder would give.
  const advice = await orderNotes(
    sys,
    steps.filter((s) => !s.sub).map((s) => ({ name: s.name, column: s.column || sys.system.name, copies: nums(s.copies), from: s.shotsOut.flatMap((x) => x.moves.map((m) => m.path[0] ?? null)) })),
  );
  return [...out, ...notes, ...wordNotes(steps), ...advice];
}

// What each waits for, and its job (needs.ts).
const planOf = ({ steps, nums }: Built): PlanStep[] =>
  steps.map((s) => ({
    id: s.id,
    title: s.sub ?? words(s.title).en,
    column: s.column,
    bench: !!s.sub,
    copies: nums(s.copies),
    moves: s.shotsOut.flatMap((x) => x.moves.map((m) => ({ copies: nums(m.items.includes(ALL_NEW) ? s.copies : s.copies.filter((c) => m.items.includes(c.item))), path: m.path }))),
    job: s.job && !s.column ? words(s.job) : null,
    ...(s.needs && { needs: s.needs }),
  }));

// ---------- The commands ----------

export async function checkSteps(sys: System) {
  const b = await build(sys);
  const list = await problems(sys, b);
  console.log(list.length ? list.join("\n") : "Nothing to fix.");
  console.log(`(${b.steps.length} steps, ${b.steps.reduce((n, s) => n + s.shotsOut.length, 0)} pictures)`);
  const plan = planOf(b);
  showNeeds(plan, await planNeeds(sys, plan, b.world));
}

// Six pictures to a sheet, numbered, with what each says; `only`: these steps, one picture a file.
export async function drawSteps(sys: System, only: string[]) {
  const b = await build(sys);
  const big = only.length > 0;
  const wanted = b.steps.filter((s) => !big || only.includes(s.id));
  if (!wanted.length) throw new Error(`No step called ${only.join(", ")}.`);
  const list: { rgb: Uint8Array; text: string; name: string }[] = [];
  for (const s of wanted) {
    const before = b.steps.slice(0, b.steps.indexOf(s)).filter((x) => x.column === s.column).flatMap((x) => x.items);
    const own = new Set(s.copies.map((c) => c.item));
    const add = (scene: Scene, name: string, text: string) => list.push({ rgb: drawScene(sys, scene, own, big ? 1.5 : 1).rgb, name, text: `${s.name}, ${name}: ${text}${scene.labels.map((l) => ` [${l.n + 1}] ${l.text}`).join("")}` });
    s.shotsOut.forEach((x, i) => add(sceneOf(b.all, before, s.items, s.shotsOut, i, "en"), `picture ${i + 1}`, x.text.en));
    if (s.flipOut) for (const wrong of [false, true]) add(flipScene(b.all, before, s.items, s.flipOut, wrong), wrong ? "wrong way" : "right way", (wrong ? s.flipOut.bad : s.flipOut.ok).en);
  }
  const [w, h] = big ? [W * 1.5, H * 1.5] : [W, H];
  if (big) {
    list.forEach((p, i) => {
      const file = join(sys.dir, `step-${only.join("-")}-${i + 1}.png`);
      writeFileSync(file, png(p.rgb, w, h));
      console.log(`${file}\n   ${p.text}`);
    });
    return;
  }
  for (let s = 0; s * 6 < list.length; s++) {
    const page = list.slice(s * 6, s * 6 + 6);
    const rows = Math.ceil(page.length / 2);
    const sheet = new Uint8Array((w * 2 + 4) * (h * rows + 4 * (rows - 1)) * 3).fill(90);
    const across = w * 2 + 4;
    page.forEach((p, i) => {
      number(p.rgb, w, h, s * 6 + i + 1, 6, 6, 4);
      const [x0, y0] = [(i % 2) * (w + 4), Math.floor(i / 2) * (h + 4)];
      for (let y = 0; y < h; y++) sheet.set(p.rgb.subarray(y * w * 3, (y + 1) * w * 3), ((y0 + y) * across + x0) * 3);
    });
    const file = join(sys.dir, `steps-${s + 1}.png`);
    writeFileSync(file, png(sheet, across, h * rows + 4 * (rows - 1)));
    console.log(`${file}\n${page.map((p, i) => `   ${s * 6 + i + 1}: ${p.text}`).join("\n")}`);
  }
}

type RemoteShot = { text: Words; camera: StepCamera | null; moves: { items: string[]; path: V3[] }[]; cut: ShotCut | null; turn?: boolean; clear: string[]; hidden: string[]; labels: { item: string; at: V3; d: [number, number]; text: Words }[] };
type Remote = {
  id: string;
  kind: string;
  title: string;
  draft?: boolean;
  changed_at?: string;
  title_he?: string;
  sub_assembly?: string;
  job?: string;
  items?: string[];
  shots?: RemoteShot[];
  tools?: string[];
  check?: Words;
  warn?: Words;
  why?: Words;
  flip?: { item: string; axis: CutAxis; camera: StepCamera | null; cut: ShotCut | null; ok: Words; bad: Words };
};
type Listed = { system_id: string; steps: Remote[]; sub_assemblies: { code: string; name: string; items?: string[]; steps: Remote[] }[] }[];
type Sent = Record<string, { id: string; at: string }>;

const pictures = (s: Step) => ({
  shots: s.shotsOut.map(({ text, camera, moves, cut, clear, hidden, labels, turn }) => ({ text, camera, moves, cut, clear, hidden, labels, ...(turn && { turn }) })),
  tools: s.tools ?? [],
  check: words(s.check),
  ...(s.warn && { warn: words(s.warn) }),
  ...(s.why && { why: words(s.why) }),
  flip: s.flipOut && { item: s.flipOut.item, axis: s.flipOut.axis, camera: s.flipOut.camera, cut: s.flipOut.cut, ok: s.flipOut.ok, bad: s.flipOut.bad },
});

const online = (sys: System) => {
  if (!sys.system.id || !sys.system.robotId) throw new Error("Only a system read from OrbitParts can do this. Read it again.");
  return { robot_id: sys.system.robotId, system_id: sys.system.id };
};

type ToFix = { steps: { id: string; n: number; title: string; sub_assembly?: string; asked?: { picture: number; sentence: Words; what: string; how_many: number }[]; changed_in_cad?: { part: string; what: string }[]; new_pictures_wait?: true }[] };
const sentIds = (sys: System): Sent => {
  const at = join(sys.dir, "steps-sent.json");
  return existsSync(at) ? (JSON.parse(readFileSync(at, "utf8")) as Sent) : {};
};

// What builders asked about and what CAD changed since the pictures: the first thing to look at in a session.
export async function showToFix(sys: System) {
  const { steps } = await call<ToFix>("get_assembly_to_fix", online(sys));
  if (!steps.length) return console.log("Nothing to fix: nobody asked about a picture, and CAD changed no step's parts.");
  const mine = new Map(Object.entries(sentIds(sys)).map(([id, x]) => [x.id, id]));
  for (const s of steps) {
    console.log(`${s.sub_assembly ? `${s.sub_assembly} ` : ""}${s.n}. ${s.title} (${mine.get(s.id) ?? "not in steps.json: run pull"})${s.new_pictures_wait ? ": new pictures already wait for CAD" : ""}`);
    for (const a of s.asked ?? []) console.log(`   "?" picture ${a.picture}, ${a.what}${a.how_many > 1 ? ` (${a.how_many} people)` : ""}: ${a.sentence.en}`);
    if (s.changed_in_cad) console.log(`   CAD: ${s.changed_in_cad.map((c) => `${c.part} ${c.what}`).join("; ")}`);
  }
}

// The steps as they are on the page now, written as steps.json with the cameras they have, so approved ones can
// be drawn again even when they were changed there or written on another PC. The one before is kept beside it.
export async function pullSteps(sys: System) {
  const [got] = await call<Listed>("list_assembly_steps", { ...online(sys), details: true });
  const mine = new Map(Object.entries(sentIds(sys)).map(([id, x]) => [x.id, id]));
  const lost: string[] = [];
  const copy = new Map(sys.insts.map((c) => [c.item, `${c.n}#${c.k}`]));
  const part = new Map(sys.parts.map((_, i) => [keyOf(sys, i + 1), i + 1]));
  const sel = (title: string) => (item: string): Sel[] => {
    const s = copy.get(item) ?? part.get(item);
    if (s === undefined) lost.push(title);
    return s === undefined ? [] : [s];
  };
  const said = (w: Words | undefined) => (w && (w.en || w.he) ? w : undefined);
  const taken = new Set(mine.values());
  const idOf = (s: Remote) => {
    if (mine.has(s.id)) return mine.get(s.id)!;
    const base = s.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "step";
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
    taken.add(id);
    return id;
  };
  const sent: Sent = {};
  const one = (s: Remote, column: string | null): StepIn => {
    const of = sel(s.title);
    const sub = s.kind === "sub_assembly" ? got.sub_assemblies.find((x) => x.code === s.sub_assembly) : undefined;
    if (sub && !sub.items) fail("The site doesn't say yet which parts a sub-assembly holds: deploy this version first.");
    const items = sub ? sub.items : (s.items ?? []);
    const id = idOf(s);
    sent[id] = { id: s.id, at: s.changed_at ?? "" };
    const flipped = s.flip && of(s.flip.item)[0];
    return {
      id,
      ...(sub && { sub: sub.name }),
      ...(column && { in: column }),
      parts: (items ?? []).flatMap(of),
      title: { en: s.title, he: s.title_he ?? "" },
      shots: (s.shots ?? []).map((x) => ({
        text: x.text,
        ...(x.camera && { camera: x.camera }),
        ...(x.moves.length && { slide: x.moves.map((m) => ({ ...(!m.items.includes(ALL_NEW) && { parts: m.items.flatMap(of) }), path: m.path })) }),
        ...(x.cut && { cut: x.cut }),
        ...(x.turn && { turn: true }),
        ...(x.clear.length && { clear: x.clear.flatMap(of) }),
        ...(x.hidden.length && { hide: x.hidden.flatMap(of) }),
        ...(x.labels.length && { labels: x.labels.flatMap((l) => of(l.item).map((p) => ({ part: p, text: l.text, at: l.at, d: l.d }))) }),
      })),
      ...(s.tools?.length && { tools: s.tools }),
      ...(said(s.check) && { check: s.check }),
      ...(said(s.warn) && { warn: s.warn }),
      ...(said(s.why) && { why: s.why }),
      ...(s.job && { job: s.job }),
      ...(flipped && { flip: { part: flipped, axis: s.flip!.axis, ...(s.flip!.camera && { camera: s.flip!.camera }), cut: s.flip!.cut, ok: s.flip!.ok, bad: s.flip!.bad } }),
    };
  };
  const at = join(sys.dir, "steps.json");
  const old = existsSync(at) ? (JSON.parse(readFileSync(at, "utf8")) as File) : null;
  const steps = [...got.sub_assemblies.flatMap((x) => x.steps.map((s) => one(s, x.name))), ...got.steps.map((s) => one(s, null))];
  if (old) {
    const kept = `steps-before-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
    writeFileSync(join(sys.dir, kept), JSON.stringify(old, null, 1));
    console.log(`The steps.json that was here is ${kept}.`);
  }
  writeFileSync(at, JSON.stringify({ ai_name: old?.ai_name ?? "Claude", steps }, null, 1));
  writeFileSync(join(sys.dir, "steps-sent.json"), JSON.stringify(sent, null, 1));
  console.log(`${steps.length} steps written to ${at}, as they are on the page.`);
  if (lost.length) console.log(`Parts that aren't in this copy of the system any more, left out of: ${uniq(lost).join("; ")}. Read the system again first if the CAD moved on.`);
}

// New pictures for approved steps: the CAD Team sees them beside the old ones and takes them or not.
export async function redrawSteps(sys: System, ids: string[], apply: boolean) {
  const place = online(sys);
  const sent = sentIds(sys);
  const b = await build(sys);
  const [got] = await call<Listed>("list_assembly_steps", { ...place, details: true });
  const now = new Map([...got.steps, ...got.sub_assemblies.flatMap((x) => x.steps)].map((s) => [s.id, s]));
  const changes = ids.map((id) => {
    const s = b.steps.find((x) => x.id === id) ?? fail(`No step called ${id} in steps.json.`);
    const there = sent[id] && now.get(sent[id].id);
    if (!there) return fail(`${s.name} isn't on the page. Run pull first.`);
    if (there.draft) return fail(`${s.name} is still a draft: change it with --send.`);
    if (!s.sub && [...(there.items ?? [])].sort().join() !== [...s.items].sort().join()) console.log(`${s.name}: its parts aren't the ones on the page. Only the pictures are sent; CAD changes the parts on the page.`);
    const said = words(s.title).he;
    return { action: "redraw", step: there.id, ...(said && { title_he: said }), ...pictures(s) };
  });
  const list = [...b.notes, ...wordNotes(b.steps.filter((s) => ids.includes(s.id)))].filter((n) => b.steps.some((s) => ids.includes(s.id) && n.startsWith(s.name)));
  if (list.length) console.log(`${list.join("\n")}\n`);
  const args = { ...place, ai_name: b.file.ai_name, changes };
  const plan = await call<{ confirm_token: string | null; preview: { changes: string[] } }>("draft_assembly_steps", args);
  console.log(plan.preview.changes.join("\n"));
  if (!apply || !plan.confirm_token) return console.log("Nothing sent. Add --apply to send these pictures.");
  await call("draft_assembly_steps", { ...args, confirm_token: plan.confirm_token, confirm_large: true });
  console.log("Sent. Everyone keeps the old pictures until the CAD Team presses Use them on the Assembly page.");
}

// Sends them as drafts. A step sent before changes the same draft, unless someone changed, approved
// or deleted it since: theirs stays.
export async function sendSteps(sys: System, apply: boolean) {
  if (!sys.system.id || !sys.system.robotId) throw new Error("Only a system read from OrbitParts can be sent. Read it again.");
  const { system } = sys;
  const b = await build(sys);
  const list = await problems(sys, b);
  if (list.length) console.log(`${list.join("\n")}\n`);
  const remote = async () => {
    const [got] = await call<Listed>("list_assembly_steps", { robot_id: system.robotId, system_id: system.id, details: true });
    return { steps: new Map([...got.steps, ...got.sub_assemblies.flatMap((x) => x.steps)].map((s) => [s.id, s])), column: (name: string) => (name ? (got.sub_assemblies.find((x) => x.name === name)?.steps ?? []) : got.steps).map((s) => s.id) };
  };
  const at = join(sys.dir, "steps-sent.json");
  const sent = existsSync(at) ? (JSON.parse(readFileSync(at, "utf8")) as Sent) : {};
  const was0 = await remote();
  const now = was0.steps;
  const changes: Record<string, unknown>[] = [];
  const mine: string[] = [];
  // A new one goes where steps.json has it: before the next step of its column that is there already.
  const next = (s: Step) => b.steps.slice(b.steps.indexOf(s) + 1).flatMap((x) => (x.column === s.column && sent[x.id] && now.has(sent[x.id].id) ? [sent[x.id].id] : []))[0];
  for (const s of b.steps) {
    const was = sent[s.id];
    const there = was && now.get(was.id);
    if (was && (!there || !there.draft || there.changed_at !== was.at)) {
      console.log(`Left as it is: ${s.name} (${!there ? "deleted" : there.draft ? "changed on the page" : "approved"} since it was sent).`);
      continue;
    }
    const t = words(s.title);
    const content = {
      title: t.en || t.he,
      title_he: t.he,
      parts: s.items,
      ...(s.bring && { brings_in_steps: s.bring.map((r) => sent[r]?.id ?? r) }),
      ...pictures(s),
    };
    mine.push(s.id);
    if (was) changes.push({ action: "edit", step: was.id, ...(s.sub && { name: s.sub }), ...content });
    else if (s.sub) changes.push({ action: "add_sub_assembly", ref: s.id, before: next(s), name: s.sub, ...content });
    else changes.push({ action: "add_step", ref: s.id, before: next(s), in: s.in ?? null, ...content });
  }
  // The system's own column first: a sub-assembly is made by its step there, before the steps inside it.
  changes.sort((x, y) => Number(!!x.in) - Number(!!y.in));
  const gone = Object.entries(sent).filter(([id, was]) => !b.steps.some((s) => s.id === id) && now.get(was.id)?.draft && now.get(was.id)?.changed_at === was.at);
  // Taken out of steps.json: the last ones first, so a sub-assembly goes after its steps.
  for (const [, was] of gone.reverse()) changes.push({ action: "delete", step: was.id });
  // Steps that changed places in steps.json; steps written on the page keep theirs.
  for (const column of uniq(b.steps.map((s) => s.column))) {
    const dropped = new Set(gone.map(([, was]) => was.id));
    const there = was0.column(column).filter((id) => !dropped.has(id));
    const order = b.steps.filter((s) => s.column === column).flatMap((s) => (sent[s.id] && there.includes(sent[s.id].id) ? [sent[s.id].id] : []));
    if (there.filter((id) => order.includes(id)).join() === order.join()) continue;
    if (b.steps.some((s) => s.column === column && !sent[s.id])) {
      console.log("The order changes too: send once more after this.");
      continue;
    }
    const ours = new Set(order);
    changes.push({ action: "reorder", in: column || null, steps: there.map((id) => (ours.has(id) ? order.shift()! : id)) });
  }
  // Last, once every step is there in its place: what each waits for, and its job.
  const steps = planOf(b);
  const needs = await planNeeds(sys, steps, b.world);
  const ref = (id: string) => sent[id]?.id ?? id;
  const planned = steps.filter((s) => mine.includes(s.id));
  if (planned.length) changes.push({ action: "plan", steps: planned.map((s) => ({ step: ref(s.id), needs: needs.get(s.id)!.filter((id) => sent[id] || mine.includes(id)).map(ref), ...(!s.column && { job: s.job }) })) });
  if (!changes.length) return console.log("Nothing to send.");
  const args = { robot_id: system.robotId, system_id: system.id, ai_name: b.file.ai_name, changes };
  const plan = await call<{ confirm_token: string | null; preview: { changes: string[] } }>("draft_assembly_steps", args);
  console.log(plan.preview.changes.join("\n"));
  if (!apply || !plan.confirm_token) return console.log("Nothing sent. Add --apply to send these as drafts.");
  const done = await call<{ steps: Record<string, string> }>("draft_assembly_steps", { ...args, confirm_token: plan.confirm_token, confirm_large: true });
  const after = await remote();
  for (const [id] of gone) delete sent[id];
  for (const id of mine) {
    const step = done.steps[id] ?? sent[id]?.id;
    if (step) sent[id] = { id: step, at: after.steps.get(step)?.changed_at ?? "" };
  }
  writeFileSync(at, JSON.stringify(sent, null, 1));
  console.log(`Sent ${changes.length} changes as drafts. The CAD Team sees them on the Assembly page.`);
}
