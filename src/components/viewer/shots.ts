// An assembly step's picture on the model (plan/assembly-steps.md, Harel 2026-12-25): the parts it
// shows, the ones that slide in along their real way, its cut and see-through parts, and where its
// labels and arrows go (drawn by assembly/ShotMarks.tsx over the view). Also what the step editor
// asks of the 3D: the point tapped for a label, the free way out of a part, and the stills.
import * as THREE from "three";
import type { StepCamera } from "@/db/schema";
import { cover, marksOf, offsetAt, SHOT_ASPECT, type CutAxis, type Marks, type Scene, type Time, type V3 } from "@/lib/assembly/guide";
import type { Inst } from "@/lib/check/connections";
import { filmOf, HOP, span, tracksOf, type Kind, type Take } from "@/lib/assembly/film";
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
  watchFilm: (cb: (f: FilmFrame | null) => void) => () => void; // where the film's parts are, at every frame of it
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

// What the tray under the picture needs at a frame of the film (components/assembly/Tray.tsx): the step's
// copies still waiting in it, and the ones on their way, with where (px in the view) their way in begins, how
// big they are there, and where they are now.
export type FilmFrame = {
  waiting: string[];
  going: { keys: string[]; fly: number; from: [number, number] | null; r: number; at: [number, number] | null }[];
  turn: number | null; // 0..1 while the build is being turned over (StepShot.turn), else null
};

const V = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
type Copy = { m: number; i: number; home: THREE.Matrix4 };
// What goes in as one: its copies, their middle in place and how far out they reach from it.
type Thing = { copies: Copy[]; middle: THREE.Vector3; r: number };
// `from`: "tray" flies out of the parts tray; "here" was moved in an earlier picture and is in the 3D already.
type Shot1 = Take & { thing: Thing; path: V3[]; axis: THREE.Vector3; from: "tray" | "here"; key: { r: number; out: number } | null };
type Reel = {
  scenes: readonly Scene[];
  things: Map<string, Thing>; // by its first copy's key
  scene: Scene;
  takes: Shot1[];
  later: string[]; // copies the pictures after this one move: still in the tray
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
  const bench = createBench(stage.root); // the dark floor under the build, and the hex key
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
    filmWatchers.forEach((cb) => cb(null));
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
    return { copies, middle: box.getCenter(new THREE.Vector3()), r: box.getSize(new THREE.Vector3()).length() / 2 };
  };
  // Everything the step's pictures move, once.
  const thingsOf = (scenes: readonly Scene[], kindOf: (key: string) => Kind) => {
    const things = new Map<string, Thing>();
    const taken = new Set<string>();
    for (const s of scenes)
      for (const t of tracksOf(s.moves, kindOf)) {
        if (t.keys.some((k) => taken.has(k))) continue;
        t.keys.forEach((k) => taken.add(k));
        const thing = thingOf(t.keys);
        if (thing) things.set(t.keys[0], thing);
      }
    return things;
  };
  let floor: { box: THREE.Box2; z: number; on: THREE.Box2[] } | null = null;

  const between = (a: StepCamera, b: StepCamera, k: number): StepCamera => {
    const qa = lookFrom(V(a.dir));
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qa.slerp(lookFrom(V(b.dir)), k));
    return { target: V(a.target).lerp(V(b.target), k).toArray(), dir: dir.toArray(), half: a.half * (b.half / a.half) ** k, projection: b.projection };
  };
  // From a little higher, wide enough for where the parts come in from and where they go.
  const wideOf = (close: StepCamera, takes: readonly Shot1[]): StepCamera => {
    const own = V(close.dir).normalize();
    const dir = own.y > -0.05 && own.y < 0.55 ? own.setY(0.62).normalize() : own;
    const q = lookFrom(dir);
    const { w, h } = size();
    const pts = takes.flatMap((t) => {
      const c = t.thing.middle.clone().add(V(t.path[0]).divideScalar(1000));
      return [-1, 1].map((k) => c.clone().addScalar(k * t.thing.r * 0.6));
    });
    const seen = pts.map((p) => p.applyMatrix4(stage.root.matrixWorld));
    const c = V(close.target);
    for (const x of [-1, 1]) for (const y of [-1, 1]) seen.push(c.clone().add(new THREE.Vector3(x * close.half * 0.8, y * close.half * 0.8, 0).applyQuaternion(q)));
    const wide = w && h ? w / h : 1.6;
    let fit = closePose(seen, q, wide);
    // With all of the build too, unless that would push the camera far off.
    const all = closePose([...seen, ...(floor ? [new THREE.Vector3(floor.box.min.x, floor.box.min.y, floor.z), new THREE.Vector3(floor.box.max.x, floor.box.max.y, floor.z)].map((p) => p.applyMatrix4(stage.root.matrixWorld)) : [])], q, wide);
    if (fit && all && all.half < fit.half * 1.5) fit = all;
    return { target: (fit?.target ?? c).toArray(), dir: dir.toArray(), half: Math.max(close.half * 1.12, (fit?.half ?? close.half) * 1.02), projection: close.projection };
  };

  let lastKinds: (key: string) => Kind = () => "other";
  const film: ShotTools["film"] = (scenes, at, kindOf, on) => {
    lastKinds = kindOf;
    const from = on ? camera.pose() : null;
    const scene = scenes[at];
    const things = reel?.scenes === scenes ? reel.things : thingsOf(scenes, kindOf);
    dress({ ...scene, moves: [], labels: [] }, 1);
    now = scene;
    // The floor under what this picture ends with; cut open, none.
    floor = scene.cut ? null : stillFloor(scene);
    const later = [...new Set(scenes.slice(at + 1).flatMap((s) => tracksOf(s.moves, kindOf).flatMap((t) => t.keys)))];
    const earlier = new Set(scenes.slice(0, at).flatMap((s) => tracksOf(s.moves, kindOf).map((t) => t.keys[0])));
    // The deepest first (wheels on a shaft), then across the picture.
    const deep = (k: string, p: readonly V3[]) => {
      const c = copiesOf([k])[0];
      return c ? Math.round(boxOf(c.m, c.i).getCenter(new THREE.Vector3()).dot(V(p.at(-1)!).normalize()) * 200) : 0;
    };
    const sorted = scene.moves.map((m) => ({ ...m, keys: [...m.keys].sort((a, b) => deep(a, m.path) - deep(b, m.path)) }));
    const plan = filmOf(tracksOf(sorted, kindOf), !!scene.turn);
    // Not in a hex key's way: what goes in with it, and later parts shown solid (Ghosts).
    const moving = new Set([...scene.hidden, ...scene.moves.flatMap((m) => m.keys)]);
    const takes = plan.takes.flatMap((t): Shot1[] => {
      const thing = things.get(t.keys[0]) ?? thingOf(t.keys);
      if (!thing) return [];
      const axis = V(t.path.at(-1)!).normalize();
      return [{ ...t, thing, axis, from: earlier.has(t.keys[0]) ? "here" : "tray", key: t.kind === "screw" ? keyFor(thing, axis, moving) : null }];
    });
    const { w, h } = size();
    aim(scene, false);
    const close: StepCamera = scene.camera ? { ...scene.camera, half: scene.camera.half * cover(w, h) } : camera.pose();
    reel = { scenes, things, scene, takes, later, aim: plan.aim, long: plan.long, from, wide: takes.length ? wideOf(close, takes) : close, close, sec: 0, free: false, put: null };
    freeWatchers.forEach((cb) => cb(false));
    showFloor(floor);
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
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const lay = (t: Thing, at: THREE.Vector3, turn: THREE.Quaternion, size: number, moved: Set<number>) => {
    for (const c of t.copies) {
      tmp.compose(at, turn, sc.setScalar(size)).multiply(new THREE.Matrix4().makeTranslation(-t.middle.x, -t.middle.y, -t.middle.z));
      put(c.m, c.i, tmp.clone().multiply(c.home));
      moved.add(c.m);
    }
  };
  const TURNS = 3;
  const GONE = 1e-4; // still in the tray: drawn this small, so nothing in the 3D shows it
  const GROWS = 0.55; // of its flight, when the part starts to show in the 3D, as its picture fades
  // Where a take's middle is along its way in (0 where it begins, 1 in place), how it's turned and how big.
  const poseOf = (t: Shot1, sec: number, at: THREE.Vector3, turn: THREE.Quaternion) => {
    const pts = [...t.path, [0, 0, 0] as V3].map((p) => V(p).divideScalar(1000).add(t.thing.middle));
    const go = span(sec, t.go);
    const f = go * (pts.length - 1);
    const k = Math.min(Math.floor(f), pts.length - 2);
    at.copy(pts[k]).lerp(pts[k + 1], f - k);
    const spin = t.kind === "other" ? 0 : TURNS * 2 * Math.PI * (1 - go);
    turn.setFromAxisAngle(t.axis, spin);
    if (t.from === "here" || go > 0) return { spin, size: 1 };
    const fly = (sec - t.fly[0]) / Math.max(1e-6, t.fly[1] - t.fly[0]);
    return { spin, size: fly <= GROWS ? GONE : 0.7 + 0.3 * span(fly, [GROWS, 1]) };
  };
  const filmTime: ShotTools["filmTime"] = (sec) => {
    const r = reel;
    if (!r?.scene) return;
    r.sec = sec;
    stage.batch(() => {
      const moved = new Set<number>();
      for (const t of r.takes) {
        const { size } = poseOf(t, sec, pos, q1);
        lay(t.thing, pos, q1, size, moved);
      }
      touched(moved);
      // The key goes from screw to screw, and fades in and out at the ends of a row of them.
      bench.key(keyAt(r, sec));
      if (!r.free) {
        const back = r.from ? between(r.from, r.wide, span(sec, [0, r.aim[0]])) : r.wide;
        const pose = sec <= r.aim[0] ? back : between(r.wide, r.close, span(sec, r.aim));
        r.put = null;
        camera.setPose(r.takes.length || !r.from ? pose : between(r.from, r.close, span(sec, r.aim)), false);
        r.put = camera.pose();
      }
      stage.render();
    });
    tellFilm(r, sec);
    clearTimeout(settle);
    if (r.scene.cut) settle = setTimeout(recut, 150);
  };
  // Where the film's parts are on the screen, for the tray to fly them out of their tiles.
  const filmWatchers = new Set<(f: FilmFrame | null) => void>();
  const right = new THREE.Vector3();
  const tellFilm = (r: Reel, sec: number) => {
    if (!filmWatchers.size) return;
    const { w, h } = size();
    stage.root.updateMatrixWorld();
    stage.camera.updateMatrixWorld();
    right.setFromMatrixColumn(stage.camera.matrixWorld, 0).normalize();
    const scale = stage.root.matrixWorld.getMaxScaleOnAxis();
    const screen = (p: THREE.Vector3): [number, number] | null => {
      v.copy(p).applyMatrix4(stage.root.matrixWorld).project(stage.camera);
      return v.z > 1 || v.z < -1 ? null : [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
    };
    const turning = r.scene.turn ? sec / (r.aim[0] + 0.4) : 1;
    const frame: FilmFrame = { waiting: [...r.later], going: [], turn: turning < 1 ? turning : null };
    for (const t of r.takes) {
      if (sec >= t.go[1]) continue;
      if (t.from === "tray" && sec < t.fly[0]) {
        frame.waiting.push(...t.keys);
        continue;
      }
      const start = t.thing.middle.clone().add(V(t.path[0]).divideScalar(1000));
      const from = screen(start);
      const edge = screen(start.clone().addScaledVector(right.clone().divideScalar(scale), t.thing.r));
      poseOf(t, sec, pos, q1);
      const fly = t.from === "here" ? 1 : Math.min(1, Math.max(0, (sec - t.fly[0]) / Math.max(1e-6, t.fly[1] - t.fly[0])));
      frame.going.push({ keys: t.keys, fly, from, r: from && edge ? Math.hypot(edge[0] - from[0], edge[1] - from[1]) : 0, at: screen(pos) });
    }
    filmWatchers.forEach((cb) => cb(frame));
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
      const { spin } = poseOf(t, at, pos, q1);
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
    showFloor(s.cut ? null : stillFloor(s));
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
      watchFilm: (cb) => {
        filmWatchers.add(cb);
        if (reel?.scene) tellFilm(reel, reel.sec);
        return () => void filmWatchers.delete(cb);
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
      filmWatchers.clear();
      bench.dispose();
      for (const f of [mark, taken]) {
        const i = stage.beforeRender.indexOf(f);
        if (i >= 0) stage.beforeRender.splice(i, 1);
      }
    },
  };
}
