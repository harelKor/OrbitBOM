// An assembly step's picture on the model (plan/assembly-steps.md, Harel 2026-12-25): the parts it
// shows, the ones that slide in along their real way, its cut and see-through parts, and where its
// labels and arrows go (drawn by assembly/ShotMarks.tsx over the view). Also what the step editor
// asks of the 3D: the point tapped for a label, the free way out of a part, and the stills.
import * as THREE from "three";
import type { StepCamera } from "@/db/schema";
import { cover, marksOf, offsetAt, SHOT_ASPECT, type CutAxis, type Marks, type Scene, type Time, type V3 } from "@/lib/assembly/guide";
import type { CameraTools } from "./camera";
import type { SectionTools } from "./section";
import { AXES, removedBy, type Cut } from "./sectionMath";
import { stageTools, type Stage } from "./stage";
import type { PartMesh } from "./types";
import type { Visibility } from "./visibility";

export type ShotTools = {
  shot: (s: Scene | null, opts?: { time?: Time; move?: boolean; animate?: boolean }) => void; // `move: false`: the camera stays where it is
  shotTime: (t: Time) => void;
  watchShot: (cb: (m: Marks) => void) => () => void; // its labels and arrows, at every frame drawn
  shotPose: () => StepCamera; // the view now, as a picture keeps it
  shotPoint: (clientX: number, clientY: number) => { key: string; at: V3 } | null; // the point seen there, at the part's place in the CAD
  shotCentres: (keys: readonly string[]) => V3[]; // the middles of up to three of these, for the arrows
  wayOut: (keys: readonly string[]) => V3 | null; // the way with the least in the way, mm
  shotRange: (axis: CutAxis) => [number, number]; // where the shown parts are along an axis, mm
  still: (s: Scene, t?: Time) => string | null; // the picture as a JPEG data link; the view is as it was after
};

const ID = (m: number, i: number) => `${m}:${i}`;
let pen: CanvasRenderingContext2D | null = null;
export const LABEL_PX = 14;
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
): { tools: ShotTools; added: () => void; dispose: () => void } {
  let now: Scene | null = null;
  let time: Time = 1;
  let aimed = 0; // when the camera last set off for a picture
  const base = new Map<string, { m: number; i: number; at: THREE.Matrix4 }>(); // copies moved off their place
  const watchers = new Set<(m: Marks) => void>();
  const tmp = new THREE.Matrix4();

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
      now = s;
      if (s) {
        vis.tools.hideKeys(s.hidden);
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
    dress(s, t);
    if (s && move) {
      aim(s, animate);
      aimed = animate ? performance.now() : 0;
    }
  };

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
    const m = marksOf(now, time, project, w, h, LABEL_PX, (x) => textWidth(x));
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

  const still: ShotTools["still"] = (s, t = "still") => {
    const { w, h } = size();
    if (!w || !h) return null;
    const { clientWidth, clientHeight } = stage.renderer.domElement;
    if (clientWidth !== w || clientHeight !== h) stage.resize();
    const was = { s: now, time, pose: camera.pose() };
    dress(s, t);
    aim(s, false);
    const ch = Math.min(h, w / SHOT_ASPECT);
    const cw = ch * SHOT_ASPECT;
    const snip = stageTools(stage).snapshot({ x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch }, "#f4f5f8");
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
    added: () => now && dress(now, time),
    dispose: () => {
      clearTimeout(settle);
      watchers.clear();
      const i = stage.beforeRender.indexOf(mark);
      if (i >= 0) stage.beforeRender.splice(i, 1);
    },
  };
}
