// An assembly step's picture on the model (plan/assembly-steps.md, Harel 2026-12-25): the parts it
// shows, the ones that slide in along their real way, its cut and see-through parts, and where its
// labels and arrows go (drawn by assembly/ShotMarks.tsx over the view). Also what the step editor
// asks of the 3D: the point tapped for a label, the free way out of a part, and the stills.
import * as THREE from "three";
import type { StepCamera } from "@/db/schema";
import { cover, marksOf, offsetAt, SHOT_ASPECT, type CutAxis, type Marks, type Scene, type Time, type V3 } from "@/lib/assembly/guide";
import type { Inst } from "@/lib/check/connections";
import { filmOf, HOP, layOut, span, tracksOf, type Kind, type Take } from "@/lib/assembly/film";
import { createBench } from "./bench";
import { closePose, lookFrom, type CameraTools } from "./camera";
import type { SectionTools } from "./section";
import { AXES, removedBy, type Cut } from "./sectionMath";
import { stageTools, type Stage } from "./stage";
import type { PartMesh } from "./types";
import type { Visibility } from "./visibility";

export type ShotTools = {
  shot: (s: Scene | null, opts?: { time?: Time; move?: boolean; animate?: boolean }) => void; // `move: false`: the camera stays where it is
  shotTime: (t: Time) => void;
  // One picture of a step as film (lib/assembly/film.ts): `scenes` are all of the step's, so the parts of the
  // later ones wait on the bench. `on`: the camera goes on from where it is (the picture before it). Returns how long it is, in seconds.
  film: (scenes: readonly Scene[], at: number, kindOf: (key: string) => Kind, on: boolean) => number;
  filmTime: (seconds: number) => void;
  watchFree: (cb: (free: boolean) => void) => () => void; // turned by hand: the film leaves the camera alone
  backToFilm: () => void;
  watchShot: (cb: (m: Marks) => void) => () => void; // its labels and arrows, at every frame drawn
  shotPose: () => StepCamera; // the view now, as a picture keeps it
  shotPoint: (clientX: number, clientY: number) => { key: string; at: V3 } | null; // the point seen there, at the part's place in the CAD
  shotCentres: (keys: readonly string[]) => V3[]; // the middles of up to three of these, for the arrows
  wayOut: (keys: readonly string[]) => V3 | null; // the way with the least in the way, mm
  shotCopies: () => Inst[]; // every copy at its place in the CAD, for lib/assembly/check.ts
  shotRange: (axis: CutAxis) => [number, number]; // where the shown parts are along an axis, mm
  still: (s: Scene, t?: Time) => string | null; // the picture as a JPEG data link; the view is as it was after
};

const V = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
const UP = new THREE.Vector3(0, 0, 1);
type Copy = { m: number; i: number; home: THREE.Matrix4 };
// What lies on the bench as one: its copies, their middle in place, and how it lies.
type Thing = { copies: Copy[]; middle: THREE.Vector3; at: THREE.Vector3; turn: THREE.Quaternion; foot: THREE.Box2 };
type Shot1 = Take & { thing: Thing; path: V3[]; axis: THREE.Vector3; from: "bench" | "air"; key: { r: number; out: number } | null };
type Reel = {
  scenes: readonly Scene[];
  things: Map<string, Thing>; // by its first copy's key
  scene: Scene;
  takes: Shot1[];
  waiting: Thing[]; // for the pictures after this one
  aim: [number, number];
  long: number;
  from: StepCamera | null; // where the camera was when it began
  wide: StepCamera;
  close: StepCamera;
  sec: number;
  free: boolean;
  put: StepCamera | null; // where the film last put the camera
};

const ID = (m: number, i: number) => `${m}:${i}`;
let pen: CanvasRenderingContext2D | null = null;
export const LABEL_PX = 14;
export const SHOT_BACK = "#0f1219"; // behind a step's pictures, in the light look too
export function textWidth(text: string, size = LABEL_PX) {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * size * 0.55;
  pen.font = `600 ${size}px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

export function createShots(
  stage: Stage,
  meshes: PartMesh[],
  vis: Visibility,
  section: SectionTools,
  camera: CameraTools,
  fit: (box: THREE.Box3) => void,
  plain: (keys: readonly string[]) => void, // this step's parts that keep their own colours in a picture
): { tools: ShotTools; added: () => void; dispose: () => void } {
  let now: Scene | null = null;
  let time: Time = 1;
  let aimed = 0; // when the camera last set off for a picture
  const base = new Map<string, { m: number; i: number; at: THREE.Matrix4 }>(); // copies moved off their place
  const watchers = new Set<(m: Marks) => void>();
  const tmp = new THREE.Matrix4();
  const bench = createBench(stage.root);
  let reel: Reel | null = null;

  const copiesOf = (keys: readonly string[]) => {
    const want = new Set(keys);
    const out: { m: number; i: number }[] = [];
    meshes.forEach(({ keys: ks, sketch }, m) => !sketch && ks.forEach((k, i) => want.has(k) && out.push({ m, i })));
    return out;
  };
  const homeOf = (m: number, i: number) => base.get(ID(m, i))?.at ?? vis.place(m, i, new THREE.Matrix4());
  const boxOf = (m: number, i: number) => {
    const g = meshes[m].mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox!.clone().applyMatrix4(homeOf(m, i));
  };
  const put = (m: number, i: number, at: THREE.Matrix4) => {
    if (!base.has(ID(m, i))) base.set(ID(m, i), { m, i, at: vis.place(m, i, new THREE.Matrix4()) });
    vis.setPlace(m, i, at);
  };
  const touched = (ms: Iterable<number>) => {
    for (const m of ms) {
      const { mesh } = meshes[m];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere(); // rays, framing and culling test these first
      mesh.computeBoundingBox();
      const lines = mesh.children[0] as THREE.LineSegments | undefined;
      if (lines?.geometry && mesh.boundingBox) lines.geometry.boundingBox = mesh.boundingBox.clone();
    }
  };
  const home = () => {
    for (const { m, i, at } of base.values()) vis.setPlace(m, i, at);
    touched(new Set([...base.values()].map((b) => b.m)));
    base.clear();
  };

  const cuts = (s: Scene): Cut[] => (s.cut ? [{ from: s.cut.axis, normal: AXES[s.cut.axis], origin: [0, 0, 0], offset: s.cut.at, tilt: [0, 0], flip: s.cut.flip }] : []);
  const recut = () => now?.cut && section.section({ planes: cuts(now), open: false });
  let settle: ReturnType<typeof setTimeout> | undefined;
  const place = (t: Time) => {
    time = t;
    if (!now) return;
    const moved = new Set<number>();
    for (const mv of now.moves) {
      const o = offsetAt(mv, t);
      tmp.makeTranslation(o[0] / 1000, o[1] / 1000, o[2] / 1000);
      for (const { m, i } of copiesOf(mv.keys)) {
        put(m, i, tmp.clone().multiply(homeOf(m, i)));
        moved.add(m);
      }
    }
    if (now.turned) {
      const { key, axis } = now.turned;
      const turn = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...AXES[axis]), Math.PI);
      for (const { m, i } of copiesOf([key])) {
        const c = boxOf(m, i).getCenter(new THREE.Vector3());
        put(m, i, new THREE.Matrix4().makeTranslation(c).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(c.negate())).multiply(homeOf(m, i)));
        moved.add(m);
      }
    }
    touched(moved);
  };
  const shotTime = (t: Time) => {
    place(t);
    stage.render();
    // The lines round the cut faces are worked out from where the parts were: again once they stop.
    clearTimeout(settle);
    if (now?.cut && now.moves.length) settle = setTimeout(recut, 150);
  };

  const every = () => [...new Set(meshes.flatMap((p) => (p.sketch ? [] : p.keys)))];
  // Everything but the camera.
  const dress = (s: Scene | null, t: Time) =>
    stage.batch(() => {
      clearTimeout(settle);
      home();
      vis.tools.showAll();
      vis.tools.setClear(every(), false);
      vis.tools.leaveOut(s?.hidden ?? []);
      now = s;
      plain(s?.plain ?? []);
      if (s) {
        if (s.clear.length) vis.tools.setClear(s.clear, true);
        for (const mv of s.moves) if (!mv.at.length) mv.at = centres(mv.keys);
      }
      section.section(s?.cut ? { planes: cuts(s), open: false } : null);
      place(t);
      stage.render();
    });
  const size = () => ({ w: stage.el.clientWidth, h: stage.el.clientHeight });
  const aim = (s: Scene, animate: boolean) => {
    const { w, h } = size();
    if (s.camera) return camera.setPose({ ...s.camera, half: s.camera.half * cover(w, h) }, animate);
    const hidden = new Set(s.hidden);
    const box = new THREE.Box3();
    meshes.forEach(({ keys, sketch }, m) => !sketch && keys.forEach((k, i) => !hidden.has(k) && box.union(boxOf(m, i))));
    if (!box.isEmpty()) fit(box.applyMatrix4(stage.root.matrixWorld));
  };
  const shot: ShotTools["shot"] = (s, { time: t = 1, move = true, animate = true } = {}) => {
    endFilm();
    dress(s, t);
    if (s && move) {
      aim(s, animate);
      aimed = animate ? performance.now() : 0;
    }
  };

  // ---------- The film ----------
  const freeWatchers = new Set<(free: boolean) => void>();
  const setFree = (free: boolean) => {
    if (!reel || reel.free === free) return;
    reel.free = free;
    freeWatchers.forEach((cb) => cb(free));
  };
  const endFilm = () => {
    setFree(false);
    reel = null;
    bench.set(null);
    bench.key(null);
    stage.around = null;
  };
  const cornersOf = (b: THREE.Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((n) => new THREE.Vector3(n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z));
  const localBox = (m: number) => {
    const g = meshes[m].mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox!;
  };
  // A copy's corners in the model at its place: tighter than its box there when it sits at an angle.
  const corners = (c: Copy) => cornersOf(localBox(c.m)).map((p) => p.applyMatrix4(c.home));
  const thingOf = (keys: readonly string[]): Thing | null => {
    const copies = copiesOf(keys).map(({ m, i }) => ({ m, i, home: homeOf(m, i).clone() }));
    if (!copies.length) return null;
    const box = new THREE.Box3().setFromPoints(copies.flatMap(corners));
    return { copies, middle: box.getCenter(new THREE.Vector3()), at: new THREE.Vector3(), turn: new THREE.Quaternion(), foot: new THREE.Box2() };
  };
  // A single part lies on its biggest face, the long way along `right`; parts that go in together stay as they are.
  const lieDown = (t: Thing, right: THREE.Vector3) => {
    if (t.copies.length > 1) return;
    const [c] = t.copies;
    const size = localBox(c.m).getSize(new THREE.Vector3()).toArray();
    const axis = (n: number) => new THREE.Vector3().setFromMatrixColumn(c.home, n).normalize();
    const order = [0, 1, 2].sort((a, b) => size[a] - size[b]);
    const thin = axis(order[0]);
    if (thin.z < 0) thin.negate();
    t.turn.setFromUnitVectors(thin, UP);
    const long = axis(order[2]).applyQuaternion(t.turn);
    const yaw = Math.atan2(long.x * right.y - long.y * right.x, long.x * right.x + long.y * right.y);
    // The shorter way round, so nothing spins on its way in for no reason.
    const less = Math.abs(yaw) > Math.PI / 2 ? yaw - Math.sign(yaw) * Math.PI : yaw;
    t.turn.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, less));
  };
  const lying = (t: Thing) => new THREE.Box3().setFromPoints(t.copies.flatMap(corners).map((p) => p.sub(t.middle).applyQuaternion(t.turn)));

  // Where everything the step moves waits: on the bench beside the build, on the side it is seen from.
  const layBench = (scenes: readonly Scene[], kindOf: (key: string) => Kind) => {
    const things = new Map<string, Thing>();
    const taken = new Set<string>();
    const build = new THREE.Box3();
    const lowest = new THREE.Box3();
    for (const s of scenes)
      for (const t of tracksOf(s.moves, kindOf)) {
        if (t.keys.some((k) => taken.has(k))) continue; // moved in an earlier picture: it isn't on the bench any more
        t.keys.forEach((k) => taken.add(k));
        const thing = thingOf(t.keys);
        if (!thing) continue;
        things.set(t.keys[0], thing);
        const b = new THREE.Box3().setFromPoints(thing.copies.flatMap(corners));
        lowest.union(b).union(b.clone().translate(V(t.path[0]).divideScalar(1000)));
      }
    const last = scenes.at(-1)!;
    const hidden = new Set(last.hidden);
    meshes.forEach(({ keys, sketch }, m) => !sketch && keys.forEach((k, i) => !hidden.has(k) && build.union(boxOf(m, i))));
    if (build.isEmpty()) build.copy(lowest);
    buildBox = build.clone();
    const z = lowest.union(build).min.z - 0.001;
    const dir = scenes.find((s) => s.camera)?.camera?.dir ?? [1, 0.7, 1];
    // The scene's Y is up, the model's Z. Straight to one side, so the rows run along the build.
    const f = Math.abs(dir[0]) > Math.abs(dir[2]) ? new THREE.Vector3(Math.sign(dir[0]), 0, 0) : new THREE.Vector3(0, -Math.sign(dir[2]) || -1, 0);
    const r = new THREE.Vector3(-f.y, f.x, 0);
    const size = build.getSize(new THREE.Vector3());
    const mid = build.getCenter(new THREE.Vector3());
    const list = [...things.values()];
    const boxes = list.map((t) => {
      lieDown(t, r);
      return lying(t);
    });
    const along = (b: THREE.Box3, a: THREE.Vector3) => Math.abs(b.getSize(new THREE.Vector3()).dot(new THREE.Vector3(Math.abs(a.x), Math.abs(a.y), 0)));
    const laid = layOut(boxes.map((b, id) => ({ id, w: along(b, r), d: along(b, f) })), along(build, r));
    const front = mid.dot(f) + (Math.abs(f.x) * size.x + Math.abs(f.y) * size.y) / 2;
    const gap = Math.max(0.02, Math.min(0.08, Math.max(size.x, size.y) * 0.15));
    const flat = (b: THREE.Box3) => new THREE.Box2(new THREE.Vector2(b.min.x, b.min.y), new THREE.Vector2(b.max.x, b.max.y));
    const all = flat(build);
    list.forEach((t, id) => {
      const [x, y] = laid.at.get(id)!;
      const b = boxes[id];
      const off = b.getCenter(new THREE.Vector3());
      t.at.copy(r).multiplyScalar(mid.dot(r) + x).addScaledVector(f, front + gap + y).sub(new THREE.Vector3(off.x, off.y, 0));
      t.at.z = z - b.min.z;
      t.foot = flat(b.clone().translate(t.at));
      all.union(t.foot);
    });
    const side = all.getSize(new THREE.Vector2());
    all.expandByScalar(Math.max(0.03, Math.max(side.x, side.y) * 0.1));
    // The build throws its shadow only where it is near the bench.
    const under = new THREE.Box3();
    meshes.forEach(({ keys, sketch }, m) => !sketch && keys.forEach((k, i) => {
      if (hidden.has(k)) return;
      const b = boxOf(m, i);
      if (b.min.z < z + 0.03) under.union(b);
    }));
    return { things, bench: { box: all, z, on: under.isEmpty() ? [] : [flat(under)] } };
  };
  let buildBox: THREE.Box3 | null = null; // what the step has built at its end
  let floor: { box: THREE.Box2; z: number; on: THREE.Box2[] } | null = null;

  const between = (a: StepCamera, b: StepCamera, k: number): StepCamera => {
    const qa = lookFrom(V(a.dir));
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qa.slerp(lookFrom(V(b.dir)), k));
    return { target: V(a.target).lerp(V(b.target), k).toArray(), dir: dir.toArray(), half: a.half * (b.half / a.half) ** k, projection: b.projection };
  };
  // From a little higher, wide enough for what's on the bench and where it goes.
  const wideOf = (close: StepCamera, takes: readonly Shot1[]): StepCamera => {
    const own = V(close.dir).normalize();
    const dir = own.y > -0.05 && own.y < 0.55 ? own.setY(0.62).normalize() : own;
    const q = lookFrom(dir);
    const { w, h } = size();
    const pts = takes.flatMap((t) => (t.from === "air" ? [] : [new THREE.Vector3(t.thing.foot.min.x, t.thing.foot.min.y, t.thing.at.z), new THREE.Vector3(t.thing.foot.max.x, t.thing.foot.max.y, t.thing.at.z)]));
    const seen = pts.map((p) => p.applyMatrix4(stage.root.matrixWorld));
    const c = V(close.target);
    for (const x of [-1, 1]) for (const y of [-1, 1]) seen.push(c.clone().add(new THREE.Vector3(x * close.half * 0.8, y * close.half * 0.8, 0).applyQuaternion(q)));
    const wide = w && h ? w / h : 1.6;
    let fit = closePose(seen, q, wide);
    // With all of the build too, unless that would push the camera far off.
    const all = closePose([...seen, ...(buildBox ? cornersOf(buildBox).map((p) => p.applyMatrix4(stage.root.matrixWorld)) : [])], q, wide);
    if (fit && all && all.half < fit.half * 1.5) fit = all;
    return { target: (fit?.target ?? c).toArray(), dir: dir.toArray(), half: Math.max(close.half * 1.12, (fit?.half ?? close.half) * 1.02), projection: close.projection };
  };

  let lastKinds: (key: string) => Kind = () => "other";
  const film: ShotTools["film"] = (scenes, at, kindOf, on) => {
    lastKinds = kindOf;
    const from = on ? camera.pose() : null;
    const scene = scenes[at];
    const same = reel?.scenes === scenes ? reel.things : null;
    if (!same) {
      dress({ ...scene, moves: [], labels: [] }, 1);
      const laid = layBench(scenes, kindOf);
      floor = laid.bench;
      reel = { scenes, things: laid.things } as Reel;
    }
    const things = same ?? reel!.things;
    // Cut open, the parts on the bench would be cut too: they come in from the air there.
    const air = !!scene.cut;
    const later = new Set(scenes.slice(at + 1).flatMap((s) => tracksOf(s.moves, kindOf).map((t) => t.keys[0])));
    const earlier = new Set(scenes.slice(0, at).flatMap((s) => tracksOf(s.moves, kindOf).map((t) => t.keys[0])));
    const waits = air ? [] : [...things].filter(([k]) => later.has(k) && !earlier.has(k) && scene.hidden.includes(k));
    const shownToo = new Set(waits.flatMap(([, t]) => t.copies.map((c) => meshes[c.m].keys[c.i])));
    dress({ ...scene, hidden: scene.hidden.filter((k) => !shownToo.has(k)), moves: [], labels: [] }, 1);
    now = scene;
    // The deepest first (wheels on a shaft), then across the picture.
    const deep = (k: string, p: readonly V3[]) => {
      const c = copiesOf([k])[0];
      return c ? Math.round(boxOf(c.m, c.i).getCenter(new THREE.Vector3()).dot(V(p.at(-1)!).normalize()) * 200) : 0;
    };
    const sorted = scene.moves.map((m) => ({ ...m, keys: [...m.keys].sort((a, b) => deep(a, m.path) - deep(b, m.path)) }));
    const plan = filmOf(tracksOf(sorted, kindOf));
    // Not in a hex key's way: what goes in with it, and later parts shown solid (Ghosts).
    const moving = new Set([...scene.hidden, ...scene.moves.flatMap((m) => m.keys)]);
    const takes = plan.takes.flatMap((t): Shot1[] => {
      const thing = things.get(t.keys[0]) ?? thingOf(t.keys);
      if (!thing) return [];
      const axis = V(t.path.at(-1)!).normalize();
      return [{ ...t, thing, axis, from: air || earlier.has(t.keys[0]) || !things.has(t.keys[0]) ? "air" : "bench", key: t.kind === "screw" ? keyFor(thing, axis, moving) : null }];
    });
    const { w, h } = size();
    aim(scene, false);
    const close: StepCamera = scene.camera ? { ...scene.camera, half: scene.camera.half * cover(w, h) } : camera.pose();
    reel = { scenes, things, scene, takes, waiting: waits.map(([, t]) => t), aim: plan.aim, long: plan.long, from, wide: takes.length ? wideOf(close, takes) : close, close, sec: 0, free: false, put: null };
    freeWatchers.forEach((cb) => cb(false));
    floor!.on = [...floor!.on.slice(0, 1)];
    filmTime(0);
    return reel.long;
  };
  // The hex key for a screw: how thick, how far out its head is, and only when there is room for it.
  const keyFor = (t: Thing, axis: THREE.Vector3, moving: ReadonlySet<string>): Shot1["key"] => {
    const pts = corners(t.copies[0]).map((p) => p.sub(t.middle));
    const out = Math.max(...pts.map((p) => p.dot(axis)));
    const side = new THREE.Vector3().setFromMatrixColumn(t.copies[0].home, 0).normalize();
    if (Math.abs(side.dot(axis)) > 0.7) side.setFromMatrixColumn(t.copies[0].home, 1).normalize();
    const wide = Math.max(...pts.map((p) => Math.abs(p.dot(side))));
    ray.set(t.middle.clone().addScaledVector(axis, out + 0.002).applyMatrix4(stage.root.matrixWorld), axis.clone().transformDirection(stage.root.matrixWorld));
    ray.far = wide * 0.42 * 20;
    ray.firstHitOnly = false;
    const inTheWay = ray.intersectObjects(seen(), false).some((h) => !moving.has(meshes.find((q) => q.mesh === h.object)!.keys[h.instanceId ?? 0]));
    ray.far = Infinity;
    return inTheWay ? null : { r: wide * 0.42, out };
  };

  const q1 = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const lay = (t: Thing, at: THREE.Vector3, turn: THREE.Quaternion, moved: Set<number>) => {
    for (const c of t.copies) {
      tmp.makeTranslation(-t.middle.x, -t.middle.y, -t.middle.z).premultiply(new THREE.Matrix4().makeRotationFromQuaternion(turn)).premultiply(new THREE.Matrix4().makeTranslation(at));
      put(c.m, c.i, tmp.clone().multiply(c.home));
      moved.add(c.m);
    }
  };
  const TURNS = 3;
  // How far a take is along its way in (0 where it begins, 1 in place), where its middle is and how it's turned.
  const poseOf = (t: Shot1, sec: number, at: THREE.Vector3, turn: THREE.Quaternion) => {
    const pts = [...t.path, [0, 0, 0] as V3].map((p) => V(p).divideScalar(1000).add(t.thing.middle));
    const go = span(sec, t.go);
    const f = go * (pts.length - 1);
    const k = Math.min(Math.floor(f), pts.length - 2);
    at.copy(pts[k]).lerp(pts[k + 1], f - k);
    const spin = t.kind === "other" ? 0 : TURNS * 2 * Math.PI * (1 - go);
    turn.setFromAxisAngle(t.axis, spin);
    if (go > 0 || t.from === "air") return spin;
    const up = span(sec, t.lift);
    const rise = Math.min(0.15, t.thing.at.distanceTo(pts[0]) * 0.3);
    at.copy(t.thing.at).lerp(pts[0], up);
    at.z += Math.sin(Math.PI * up) * rise;
    turn.copy(t.thing.turn).slerp(q2.identity(), up);
    return spin;
  };
  const filmTime: ShotTools["filmTime"] = (sec) => {
    const r = reel;
    if (!r?.scene) return;
    r.sec = sec;
    stage.batch(() => {
      const moved = new Set<number>();
      for (const t of r.waiting) lay(t, t.at, t.turn, moved);
      for (const t of r.takes) {
        poseOf(t, sec, pos, q1);
        lay(t.thing, pos, q1, moved);
      }
      touched(moved);
      // The key goes from screw to screw, and fades in and out at the ends of a row of them.
      bench.key(keyAt(r, sec));
      const lies = [...r.waiting, ...r.takes.filter((t) => t.from === "bench" && sec < t.lift[0] + 0.12).map((t) => t.thing)];
      floor!.on = [...floor!.on.slice(0, 1), ...lies.map((t) => t.foot)];
      showFloor(r.scene.cut ? null : floor);
      if (!r.free) {
        const back = r.from ? between(r.from, r.wide, span(sec, [0, r.aim[0]])) : r.wide;
        const pose = sec <= r.aim[0] ? back : between(r.wide, r.close, span(sec, r.aim));
        r.put = null;
        camera.setPose(r.takes.length || !r.from ? pose : between(r.from, r.close, span(sec, r.aim)), false);
        r.put = camera.pose();
      }
      stage.render();
    });
    clearTimeout(settle);
    if (r.scene.cut) settle = setTimeout(recut, 150);
  };
  const showFloor = (f: typeof floor) => {
    bench.set(f);
    stage.around = f ? new THREE.Box3(new THREE.Vector3(f.box.min.x, f.box.min.y, f.z), new THREE.Vector3(f.box.max.x, f.box.max.y, f.z)).applyMatrix4(stage.root.matrixWorld) : null;
  };
  const keyAt = (r: Reel, sec: number): Parameters<typeof bench.key>[0] => {
    const row = r.takes.filter((t) => t.key);
    const i = row.findIndex((t) => sec < t.go[1] + HOP);
    if (i < 0) return null;
    const tipOf = (t: Shot1, at: number) => {
      const spin = poseOf(t, at, pos, q1);
      return { tip: pos.clone().addScaledVector(t.axis, t.key!.out - 0.0005), spin };
    };
    const t = row[i];
    const next = row[i + 1];
    const { tip, spin } = tipOf(t, Math.min(Math.max(sec, t.go[0]), t.go[1]));
    let seen = 1;
    const joined = (a: Shot1 | undefined, b: Shot1 | undefined) => !!a && !!b && b.go[0] - a.go[1] < HOP * 1.5 && a.axis.dot(b.axis) > 0.99;
    if (!joined(row[i - 1], t)) seen = Math.min(seen, span(sec, [t.go[0] - 0.25, t.go[0]]));
    if (sec > t.go[1]) {
      const k = span(sec, [t.go[1], t.go[1] + HOP]);
      if (joined(t, next)) tip.lerp(tipOf(next, next.go[0]).tip, k).addScaledVector(t.axis, Math.sin(Math.PI * k) * 0.006);
      else {
        seen = 1 - k;
        tip.addScaledVector(t.axis, k * 0.02);
      }
    }
    return { tip, axis: t.axis, turn: spin, r: t.key!.r, seen };
  };
  // Turned, moved or zoomed by hand while the film has the camera: it's theirs from then on.
  const taken = () => {
    if (!reel?.put || reel.free) return;
    const a = reel.put;
    const b = camera.pose();
    if (V(a.target).distanceTo(V(b.target)) > a.half * 1e-3 || V(a.dir).distanceTo(V(b.dir)) > 1e-3 || Math.abs(a.half - b.half) > a.half * 1e-3) setFree(true);
  };
  stage.beforeRender.push(taken);

  const centres = (keys: readonly string[]): V3[] =>
    copiesOf(keys)
      .slice(0, 3)
      .map(({ m, i }) => boxOf(m, i).getCenter(new THREE.Vector3()).multiplyScalar(1000).toArray().map((v) => Math.round(v * 10) / 10) as V3);

  // Labels and arrows, worked out for each frame from the camera it is drawn with.
  const v = new THREE.Vector3();
  const mark = () => {
    if (!watchers.size) return;
    const { w, h } = size();
    if (!now || !w || !h) return watchers.forEach((cb) => cb({ arrows: [], labels: [] }));
    stage.root.updateMatrixWorld();
    stage.camera.updateMatrixWorld();
    const project = (p: V3): [number, number] | null => {
      v.set(p[0] / 1000, p[1] / 1000, p[2] / 1000).applyMatrix4(stage.root.matrixWorld).project(stage.camera);
      return v.z > 1 || v.z < -1 ? null : [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
    };
    // The film shows the way in itself: no arrows, and a label once its part is in and the camera there.
    const r = reel?.scene ? reel : null;
    const inPlace = (key: string) => !r!.takes.some((t) => t.keys.includes(key) && r!.sec < t.go[1]);
    const m = marksOf(r ? { ...now, moves: [], labels: r.sec >= r.aim[1] ? now.labels.filter((l) => inPlace(l.key)) : [] } : now, r ? 1 : time, project, w, h, LABEL_PX, (x) => textWidth(x));
    watchers.forEach((cb) => cb(m));
  };
  stage.beforeRender.push(mark);

  const ray = new THREE.Raycaster();
  const seen = () => meshes.filter((p) => !p.sketch && p.mesh.visible).map((p) => p.mesh);
  const shotPoint: ShotTools["shotPoint"] = (x, y) => {
    const r = stage.renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), stage.camera);
    ray.far = Infinity;
    ray.firstHitOnly = false;
    const toModel = stage.root.matrixWorld.clone().invert();
    const planes = now ? cuts(now) : [];
    for (const hit of ray.intersectObjects(seen(), false)) {
      const p = hit.point.clone().applyMatrix4(toModel);
      if (hit.instanceId === undefined || planes.some((c) => removedBy(c, p))) continue;
      const m = meshes.findIndex((q) => q.mesh === hit.object);
      const key = meshes[m].keys[hit.instanceId];
      const b = base.get(ID(m, hit.instanceId));
      if (b) p.applyMatrix4(vis.place(m, hit.instanceId, new THREE.Matrix4()).invert()).applyMatrix4(b.at);
      return { key, at: p.multiplyScalar(1000).toArray().map((n) => Math.round(n * 10) / 10) as V3 };
    }
    return null;
  };

  // The way a part comes out: along the model's axes and its own, whichever fewest of its points
  // run into something. A screw's head stops it one way, so it comes out the other. Between equals,
  // towards the viewer.
  const wayOut: ShotTools["wayOut"] = (keys) => {
    const mine = copiesOf(keys);
    if (!mine.length) return null;
    const t = time;
    home();
    const toWorld = stage.root.matrixWorld;
    const dirs: THREE.Vector3[] = [];
    const add = (d: THREE.Vector3) => d.lengthSq() > 0.5 && !dirs.some((x) => x.dot(d) > 0.999) && dirs.push(d.clone());
    const own = homeOf(mine[0].m, mine[0].i);
    const col = new THREE.Vector3();
    for (const c of [0, 1, 2])
      for (const sign of [1, -1]) {
        add(new THREE.Vector3(...AXES[(["x", "y", "z"] as const)[c]]).multiplyScalar(sign));
        add(col.setFromMatrixColumn(own, c).normalize().multiplyScalar(sign));
      }
    const points: THREE.Vector3[] = [];
    const box = new THREE.Box3();
    for (const { m, i } of mine.slice(0, 8)) {
      const pos = meshes[m].mesh.geometry.getAttribute("position");
      const at = homeOf(m, i);
      box.union(boxOf(m, i));
      const step = Math.max(1, Math.floor(pos.count / (mine.length > 3 ? 16 : 40)));
      for (let k = 0; k < pos.count; k += step) points.push(new THREE.Vector3().fromBufferAttribute(pos as THREE.BufferAttribute, k).applyMatrix4(at));
    }
    const skip = new Set(mine.map(({ m, i }) => ID(m, i)));
    const others = seen();
    const span = box.getSize(new THREE.Vector3());
    const viewer = stage.camera.getWorldDirection(new THREE.Vector3()).negate().transformDirection(toWorld.clone().invert());
    ray.firstHitOnly = false;
    let best: { d: THREE.Vector3; far: number; score: number } | null = null;
    for (const d of dirs) {
      const len = Math.abs(d.x) * span.x + Math.abs(d.y) * span.y + Math.abs(d.z) * span.z;
      const far = Math.min(0.3, Math.max(0.04, len * 1.2 + 0.02));
      const w = d.clone().transformDirection(toWorld);
      let blocked = 0;
      for (const p of points) {
        ray.set(p.clone().addScaledVector(d, 2e-4).applyMatrix4(toWorld), w);
        ray.far = far;
        if (ray.intersectObjects(others, false).some((h) => !skip.has(ID(meshes.findIndex((q) => q.mesh === h.object), h.instanceId ?? 0)))) blocked++;
      }
      const score = blocked / points.length - d.dot(viewer) * 0.02;
      if (!best || score < best.score) best = { d, far, score };
    }
    ray.far = Infinity;
    place(t);
    return best && (best.d.multiplyScalar(best.far * 1000).toArray().map((n) => Math.round(n)) as V3);
  };

  // A still's bench: under what it shows.
  const stillFloor = (s: Scene): typeof floor => {
    const hidden = new Set(s.hidden);
    const box = new THREE.Box3();
    meshes.forEach(({ keys, sketch }, m) => !sketch && keys.forEach((k, i) => !hidden.has(k) && box.union(boxOf(m, i))));
    if (box.isEmpty()) return null;
    const flat = new THREE.Box2(new THREE.Vector2(box.min.x, box.min.y), new THREE.Vector2(box.max.x, box.max.y));
    const side = flat.getSize(new THREE.Vector2());
    return { box: flat.clone().expandByScalar(Math.max(side.x, side.y, 0.1) * 0.35), z: box.min.z - 0.001, on: [flat] };
  };

  const still: ShotTools["still"] = (s, t = "still") => {
    const { w, h } = size();
    if (!w || !h) return null;
    const { clientWidth, clientHeight } = stage.renderer.domElement;
    if (clientWidth !== w || clientHeight !== h) stage.resize();
    const playing = reel?.scene ? reel : null;
    const was = { s: now, time, pose: camera.pose() };
    reel = null;
    bench.key(null);
    vis.holdGhosts(true);
    dress(s, t);
    const held = floor;
    if (!s.cut) showFloor(stillFloor(s));
    aim(s, false);
    const ch = Math.min(h, w / SHOT_ASPECT);
    const cw = ch * SHOT_ASPECT;
    const snip = stageTools(stage).snapshot({ x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch }, SHOT_BACK);
    showFloor(null);
    vis.holdGhosts(false);
    if (playing) {
      // The film goes on where it was.
      const { scenes, scene, sec, free, from } = playing;
      const kinds = lastKinds;
      floor = held;
      camera.setPose(was.pose, false);
      reel = playing;
      film(scenes, scenes.indexOf(scene), kinds, false);
      reel!.from = from;
      if (free) camera.setPose(was.pose, false);
      reel!.free = free;
      filmTime(sec);
      return snip?.dataUrl ?? null;
    }
    dress(was.s, was.time);
    // Still on its way to the picture: there at once, not stopped half way.
    if (was.s && performance.now() - aimed < 1200) aim(was.s, false);
    else camera.setPose(was.pose, false);
    return snip?.dataUrl ?? null;
  };

  return {
    tools: {
      shot,
      shotTime,
      film,
      filmTime,
      watchFree: (cb) => {
        freeWatchers.add(cb);
        return () => void freeWatchers.delete(cb);
      },
      backToFilm: () => {
        if (!reel?.scene) return;
        setFree(false);
        filmTime(reel.sec);
      },
      watchShot: (cb) => {
        watchers.add(cb);
        mark();
        return () => void watchers.delete(cb);
      },
      shotPose: () => {
        const p = camera.pose();
        const { w, h } = size();
        return { ...p, half: p.half / cover(w, h) };
      },
      shotPoint,
      shotCentres: centres,
      wayOut,
      shotCopies: () => meshes.flatMap(({ mesh, keys, sketch }, m) => (sketch ? [] : keys.map((key, i) => ({ key, name: "", geometry: mesh.geometry, matrix: homeOf(m, i).clone() })))),
      shotRange: (axis) => {
        const k = { x: 0, y: 1, z: 2 }[axis];
        const hidden = new Set(now?.hidden ?? []);
        const box = new THREE.Box3();
        meshes.forEach(({ keys, sketch }, m) => !sketch && keys.forEach((key, i) => !hidden.has(key) && box.union(boxOf(m, i))));
        return box.isEmpty() ? [-100, 100] : [Math.floor(box.min.getComponent(k) * 1000), Math.ceil(box.max.getComponent(k) * 1000)];
      },
      still,
    },
    // More part files came in: they get the picture's looks too.
    added: () => now && !reel?.scene && dress(now, time),
    dispose: () => {
      clearTimeout(settle);
      watchers.clear();
      freeWatchers.clear();
      bench.dispose();
      for (const f of [mark, taken]) {
        const i = stage.beforeRender.indexOf(f);
        if (i >= 0) stage.beforeRender.splice(i, 1);
      }
    },
  };
}
