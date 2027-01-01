// The Wiring page's 3D (plan/robot-wiring.md): the robot see-through, its wires in their real colours. Drawn
// on the app's own stage and camera, so it moves like every other 3D view. Nothing is worked out here but the
// bend of a wire between two stops of its joint.
import * as THREE from "three";
import { createCamera, type CameraTools } from "@/components/viewer/camera";
import { createStage } from "@/components/viewer/stage";
import type { PartMesh } from "@/components/viewer/types";
import type { Cable, P3, Spot, WiringData, WiringLines } from "@/lib/wiring/types";

export type Look = "see" | "solid" | "wires";
// `step`: only its cables, the earlier ones faint; null = all of them. `pick`: what a tap chose.
export type Shown = { step: number | null; pick: { box?: string; cables: string[] } | null; look: Look; upper: boolean };
export type WiringScene = {
  tools: CameraTools;
  show: (s: Shown) => void;
  go: (spot: Spot) => void;
  whole: () => void;
  top: () => void; // straight down, front at the bottom
  frame: (cables: string[], at?: P3 | null) => void;
  lift: (joint: number, v: number) => void;
  dispose: () => void;
};
type Events = { pick: (p: { box?: string; cable?: string } | null) => void; lost: () => void };
// The robot's file: a JSON head, then the shapes' points and triangles.
type Head = { shapes: { p: number; n: number; q: number; lo: P3; i: number; m: number; w: number }[]; items: { s: number; k: string; m?: number; t: number[] }[] };
type Drawn = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

const V = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

class Path extends THREE.Curve<THREE.Vector3> {
  private at = [0];
  readonly len: number;
  constructor(private p: THREE.Vector3[]) {
    super();
    for (let i = 1; i < p.length; i++) this.at.push(this.at[i - 1] + p[i].distanceTo(p[i - 1]));
    this.len = this.at[this.at.length - 1];
  }
  getPoint(t: number, out = new THREE.Vector3()) {
    const d = t * this.len;
    let a = 1;
    let b = this.at.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.at[m] < d) a = m + 1;
      else b = m;
    }
    return out.copy(this.p[a - 1]).lerp(this.p[a], (d - this.at[a - 1]) / (this.at[a] - this.at[a - 1] || 1));
  }
}

const tube = (pts: P3[], r: number, sides: number) => {
  const c = new Path(pts.map(V));
  return new THREE.TubeGeometry(c, Math.max(2, Math.round(c.len / 3.2)), r, sides);
};

// Two wires twisted round each other along the path.
function strands(pts: P3[], pitch: number, off: number, r: number) {
  const run = new Path(pts.map(V));
  const n = Math.max(4, Math.round(run.len / 2.2));
  const out: THREE.Vector3[][] = [[], []];
  let x = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= n; i++) {
    const d = run
      .getPoint(Math.min(1, i / n + 0.004))
      .sub(run.getPoint(Math.max(0, i / n - 0.004)))
      .normalize();
    x = x.clone().addScaledVector(d, -x.dot(d));
    if (x.length() < 0.01) x.set(d.y, d.z, d.x).cross(d);
    x.normalize();
    const y = new THREE.Vector3().crossVectors(d, x);
    const o = run.getPoint(i / n);
    const f = ((i / n) * run.len * Math.PI * 2) / pitch;
    for (const s of [0, 1])
      out[s].push(
        o
          .clone()
          .addScaledVector(x, Math.cos(f + s * Math.PI) * off)
          .addScaledVector(y, Math.sin(f + s * Math.PI) * off),
      );
  }
  return out.map((q) => new THREE.TubeGeometry(new Path(q), n, r, 6));
}

type Wire = WiringLines["wires"][number];
const INK = 0x1b1e24;
const RED = 0xd3202a;
const shapeOf = (w: Wire, pts: P3[]) => (w.k === "can" ? strands(pts, 20, 0.9, 0.9) : w.k === "small" ? strands(pts, 46, 0.9, 0.95) : [tube(pts, w.d / 2, w.k === "main" ? 14 : 9)]);
const inkOf = (w: Wire) => (w.k === "can" ? [0xf3c412, 0x159447] : w.k === "small" ? [RED, INK] : [w.k === "net" ? 0x1f5fd6 : w.k === "usb" ? 0x0e8aa0 : w.p === "+" ? RED : INK]);

// A zip tie: a band round what it holds (the convex outline of its wires).
function band(t: WiringLines["ties"][number]) {
  const d = V(t.dir);
  const up = Math.abs(d.z) > 0.8 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const x = new THREE.Vector3().crossVectors(up, d).normalize();
  const y = new THREE.Vector3().crossVectors(d, x);
  const o = V(t.at);
  const pts: [number, number][] = [];
  for (const w of t.w) {
    const r = V(w).sub(o);
    for (let k = 0; k < 12; k++) {
      const f = (k / 6) * Math.PI;
      pts.push([r.dot(x) + Math.cos(f) * (w[3] + 0.6), r.dot(y) + Math.sin(f) * (w[3] + 0.6)]);
    }
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = (l: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of l) {
      while (h.length > 1) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  };
  const hull = half(pts).concat(half(pts.slice().reverse()));
  const cx = hull.reduce((s, h) => s + h[0], 0) / hull.length;
  const cy = hull.reduce((s, h) => s + h[1], 0) / hull.length;
  const pos: number[] = [];
  const idx: number[] = [];
  hull.forEach((h, i) => {
    const n = Math.hypot(h[0] - cx, h[1] - cy) || 1;
    for (const [s, e] of [[-1.25, 0], [1.25, 0], [1.25, 0.9], [-1.25, 0.9]])
      pos.push(
        ...o
          .clone()
          .addScaledVector(x, h[0] + ((h[0] - cx) * e) / n)
          .addScaledVector(y, h[1] + ((h[1] - cy) * e) / n)
          .addScaledVector(d, s)
          .toArray(),
      );
    const a = i * 4;
    const b = ((i + 1) % hull.length) * 4;
    for (let k = 0; k < 4; k++) {
      const l = (k + 1) % 4;
      idx.push(a + k, b + k, b + l, a + k, b + l, a + l);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// See-through: a part shows at its edges, where it turns away from the eye.
const glass = (color: number, lo: number, hi: number) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(color) }, lo: { value: lo }, hi: { value: hi } },
    vertexShader: "varying vec3 p;void main(){vec4 q=modelViewMatrix*instanceMatrix*vec4(position,1.);p=q.xyz*1000.;gl_Position=projectionMatrix*q;}",
    fragmentShader:
      "varying vec3 p;uniform vec3 c;uniform float lo,hi;void main(){vec3 n=normalize(cross(dFdx(p),dFdy(p)));vec3 v=isOrthographic?vec3(0.,0.,1.):normalize(p);float f=1.-abs(dot(n,v));gl_FragColor=vec4(c,mix(lo,hi,f*f*f));\n#include <colorspace_fragment>\n}",
  });
const solid = (color: number) => new THREE.MeshStandardMaterial({ color, flatShading: true, side: THREE.DoubleSide, roughness: 0.6, metalness: 0 });
// The kinds of thing the robot's file marks: its own parts, and the boxes the wiring tool put in.
const DEVICE: Record<string, number> = { pdp: 0x4a5260, rio: 0x5b6472, vrm: 0x3f8f63, pigeon: 0xb9c0cb, mpm: 0xd98324, canivore: 0x2f7d4f, canifier: 0x3b7f8c, reg: 0x6b7c93, pi: 0x3a414c, breaker: 0xb4373f, plugA: 0x8d95a3, plugB: 0x6d7583 };

export function createWiring(el: HTMLElement, bin: ArrayBuffer, data: WiringData, lines: WiringLines, on: Events): WiringScene {
  const stage = createStage(el, { lost: on.lost });
  const canvas = stage.renderer.domElement;
  // Light in dark mode too: black wires have to be seen, and a wire's colour is what members go by.
  canvas.style.background = "linear-gradient(to bottom, #f6f7f9, #d5dae2)";
  const scene = new THREE.Group(); // millimetres; the stage is in metres
  scene.scale.setScalar(0.001);
  stage.root.add(scene);
  stage.world.updateMatrixWorld(true);

  // One group for each joint: what rides on it goes in `ride`, and lift() moves `arm`.
  const joints = data.joints.map((j) => {
    const arm = new THREE.Group();
    const ride = new THREE.Group();
    arm.position.copy(V(j.at ?? [0, 0, 0]));
    ride.position.copy(arm.position).negate();
    arm.add(ride);
    scene.add(arm);
    return { ...j, arm, ride, v: j.from, home: arm.position.clone(), turnAxis: V(j.axis) };
  });
  const onto = (n: number | undefined) => (n ? joints[n - 1].ride : scene);

  // ---------- the robot
  const headLength = new DataView(bin).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, headLength))) as Head;
  const base = 4 + headLength;
  const shapes = head.shapes.map((s) => {
    const q = new Uint16Array(bin, base + s.p, s.n * 3);
    const p = new Float32Array(s.n * 3);
    for (let i = 0; i < p.length; i++) p[i] = q[i] * s.q + s.lo[i % 3];
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setIndex(new THREE.BufferAttribute(s.w === 2 ? new Uint16Array(bin, base + s.i, s.m) : new Uint32Array(bin, base + s.i, s.m), 1));
    return g;
  });
  const device = Object.fromEntries(Object.entries(DEVICE).map(([k, c]) => [k, solid(c)]));
  const SEE: Record<string, THREE.Material> = { chassis: glass(0x44546a, 0.035, 0.3), shell: glass(0x44546a, 0.01, 0.08), upper: glass(0x44546a, 0.008, 0.07), battery: glass(0x222a35, 0.07, 0.4), motor: glass(0x0a4fd6, 0.1, 0.5), ...device };
  const SOLID: Record<string, THREE.Material> = { chassis: solid(0xc3c9d2), shell: glass(0x44546a, 0.012, 0.12), upper: solid(0xd9dde4), battery: solid(0x3a414c), motor: solid(0x5f8fe0), ...device };
  const parts: THREE.InstancedMesh[] = [];
  const alike = new Map<string, Head["items"]>();
  for (const o of head.items) {
    const k = `${o.s}|${o.k}|${o.m ?? 0}`;
    const l = alike.get(k);
    if (l) l.push(o);
    else alike.set(k, [o]);
  }
  for (const l of alike.values()) {
    const m = new THREE.InstancedMesh(shapes[l[0].s], SEE[l[0].k] ?? SEE.chassis, l.length);
    l.forEach(({ t }, i) => m.setMatrixAt(i, new THREE.Matrix4().set(t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], t[9], t[10], t[11], 0, 0, 0, 1)));
    m.frustumCulled = false;
    m.userData.k = l[0].k;
    parts.push(m);
    onto(l[0].m).add(m);
  }

  // ---------- wires, connectors, ties
  const lit: Drawn[] = [];
  const hits: Drawn[] = [];
  const cableOf = new Map<string, Cable>(data.cables.map((c) => [c.id, c]));
  const stepOf = (id: string) => cableOf.get(id)?.step ?? 0;
  const add = (g: THREE.BufferGeometry, color: number, cables: string[], to: THREE.Object3D = scene, rough = 0.5) => {
    const m: Drawn = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 }));
    m.renderOrder = 2;
    m.userData = { cables, step: Math.min(...cables.map(stepOf)), state: "full" };
    to.add(m);
    lit.push(m);
    return m;
  };
  const loops: { w: Wire; ms: Drawn[] }[] = [];
  for (const w of lines.wires) {
    const ms = shapeOf(w, w.pts ?? w.poses![0]).map((g, i) => add(g, inkOf(w)[i], [w.c], onto(w.r)));
    hits.push(...ms);
    if (w.poses) loops.push({ w, ms });
  }
  for (const p of lines.plugs) {
    const can = p.k === "can";
    const len = can ? 14.6 : 20.6;
    const side = can ? 6 : 7.9;
    const color = can ? [0x454b56, 0x2b2f37] : p.p === "+" ? [0xe0444d, 0xb3141f] : [0x454a54, 0x23262d];
    for (const s of [-1, 1]) {
      const m = add(new THREE.BoxGeometry(side, side, len), color[s > 0 ? 1 : 0], [p.c], scene, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(p.dir));
      m.position.copy(V(p.at)).addScaledVector(V(p.dir), s * (len / 2 + 0.2));
      hits.push(m);
    }
  }
  const pad = new THREE.BoxGeometry(15, 15, 1.6);
  for (const t of lines.ties) {
    const m = add(band(t), 0xffffff, t.c, onto(t.r));
    m.material.side = THREE.DoubleSide;
    m.material.emissive.setHex(0x8a8a8a);
    if (t.on && t.up && !t.r) {
      const hub = add(pad, 0x7fb0ff, t.c, scene, 0.8);
      hub.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(t.up));
      hub.position.copy(V(t.on)).addScaledVector(V(t.up), 0.8);
    }
  }

  // ---------- names over the 3D: the boxes, the cables of the open step, the PDP's numbers
  type Label = { e: HTMLElement; at: THREE.Vector3; cable?: string; box?: string; num?: boolean };
  const names = document.createElement("div");
  names.className = "wiring-names";
  names.setAttribute("translate", "no");
  el.append(names);
  const labels: Label[] = [];
  const label = (text: string, at: P3, x: Omit<Label, "e" | "at"> = {}) => {
    const e = document.createElement(x.box ? "button" : "div");
    e.textContent = text;
    if (x.num) e.className = "num";
    if (x.box) e.addEventListener("click", () => on.pick({ box: x.box }));
    names.append(e);
    labels.push({ e, at: V(at), ...x });
  };
  const boxes = data.boxes.filter((b) => b.at);
  for (const b of boxes) label(b.name, b.at!, { box: b.name });
  // The tool's own names, less the ones a box already says ("2 Orange Pis").
  for (const l of data.labels) if (l.c) label(l.t, l.at, { cable: l.c });
    else if (!boxes.some((b) => V(b.at!).distanceTo(V(l.at)) < 45)) label(l.t, l.at);
  for (const p of data.ports) label(String(p.ch), p.at, { num: true, cable: data.cables.find((c) => c.ch === p.ch)?.id });

  // ---------- the camera: it turns about a wire, connector or box under the pointer first, then the
  // see-through robot behind it
  stage.world.updateMatrixWorld(true);
  let now: Shown = { step: null, pick: null, look: "see", upper: true };
  const boxOf = (list: THREE.Mesh[]) => {
    const all = new THREE.Box3();
    const one = new THREE.Box3();
    for (const m of list) {
      if (!m.visible) continue;
      const own = m as THREE.Mesh & { boundingBox?: THREE.Box3 | null; computeBoundingBox?: () => void };
      if (own.computeBoundingBox && !own.boundingBox) own.computeBoundingBox();
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      all.union(one.copy(own.boundingBox ?? m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
    }
    return all;
  };
  const clear = (m: THREE.Mesh) => !(m.userData.k in DEVICE) && now.look !== "solid";
  const under = new THREE.Mesh() as THREE.Mesh & { boundingBox: THREE.Box3 };
  under.boundingBox = boxOf(parts);
  under.raycast = (ray, out) => {
    const seen = (l: THREE.Mesh[]) => l.filter((m) => m.visible);
    const a = ray.intersectObjects([...seen(lit), ...seen(parts).filter((m) => !clear(m))], false)[0] ?? ray.intersectObjects(seen(parts).filter(clear), false)[0];
    if (a) out.push({ distance: a.distance, point: a.point, object: under });
  };
  const cam = createCamera(stage, () => boxOf([...lit, ...parts]), [{ mesh: under } as unknown as PartMesh]);
  const { tools } = cam;

  const stateOf = (step: number) => (now.step === null || data.steps[now.step]?.all || step === now.step ? "full" : step < now.step ? "dim" : "off");
  const paint = () => {
    for (const m of parts) {
      const k = m.userData.k as string;
      m.material = (now.look === "solid" ? SOLID : SEE)[k] ?? SEE.chassis;
      m.visible = now.look === "wires" ? k in DEVICE || k === "motor" : k === "upper" ? now.upper : true;
    }
    for (const m of lit) {
      let s = stateOf(m.userData.step as number);
      if (now.pick) s = (m.userData.cables as string[]).some((c) => now.pick!.cables.includes(c)) ? "full" : s === "off" ? "off" : "dim";
      m.userData.state = s;
      m.visible = s !== "off";
      const o = s === "dim" ? (now.pick ? 0.12 : 0.2) : 1;
      if (m.material.transparent !== o < 1) m.material.needsUpdate = true;
      m.material.transparent = o < 1;
      m.material.opacity = o;
      m.material.depthWrite = o === 1;
    }
    stage.render();
  };

  const lift = (i: number, v: number) => {
    const j = joints[i];
    if (!j || j.v === v) return;
    j.v = v;
    if (j.kind === "slide") j.arm.position.copy(j.home).addScaledVector(j.turnAxis, v);
    else j.arm.quaternion.setFromAxisAngle(j.turnAxis, (v * Math.PI) / 180);
    for (const { w, ms } of loops) {
      if (w.j !== i + 1) continue;
      const t = (v - j.from) / j.step;
      const k = Math.max(0, Math.min(w.poses!.length - 2, Math.floor(t)));
      const f = Math.min(1, t - k);
      const pts = w.poses![k].map((p, n) => p.map((c, a) => c + (w.poses![k + 1][n][a] - c) * f) as P3);
      shapeOf(w, pts).forEach((g, n) => {
        ms[n].geometry.dispose();
        ms[n].geometry = g;
      });
    }
    stage.render();
  };

  // A spot as the wiring tool writes it: look at, look along, and how wide (mm).
  const go = ([to, along, wide]: Spot) => {
    const d = new THREE.Vector3(-along[0], -along[2], along[1]).normalize();
    const h = canvas.clientHeight || 1;
    tools.setPose({ target: [to[0] / 1000, to[2] / 1000, -to[1] / 1000], dir: d.toArray(), half: ((wide * 0.287) / 1000) * Math.max(1, (1.5 * h) / (canvas.clientWidth || 1)), projection: tools.projection() });
  };
  // Straight down on all of it, whatever the shape of the view; the front at the bottom.
  const top = () => {
    const box = boxOf([...lit, ...parts]);
    const size = box.getSize(new THREE.Vector3());
    const aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1);
    tools.setPose({ target: box.getCenter(new THREE.Vector3()).toArray(), dir: [0, 1, 0.001], half: (Math.max(size.z, size.x / aspect) / 2) * 1.12, projection: tools.projection() });
  };
  const frame = (cables: string[], at?: P3 | null) => {
    const box = boxOf(lit.filter((m) => (m.userData.cables as string[]).some((c) => cables.includes(c))));
    if (at) box.expandByPoint(scene.localToWorld(V(at)));
    if (!box.isEmpty()) tools.frameBox(box.expandByScalar(0.05));
  };

  // ---------- the pointer: a wire lights up under the mouse, a tap picks it
  const ray = new THREE.Raycaster();
  const aim = (x: number, y: number) => {
    const b = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2), stage.camera);
  };
  const wireAt = (x: number, y: number, slack: number): string | null => {
    const list = hits.filter((m) => m.visible && (m.userData.state === "full" || now.pick));
    for (const [dx, dy] of [[0, 0], [slack, 0], [-slack, 0], [0, slack], [0, -slack]]) {
      aim(x + dx, y + dy);
      const h = ray.intersectObjects(list, false);
      if (h.length) return ((h.find((q) => q.object.userData.state === "full") ?? h[0]).object.userData.cables as string[])[0];
    }
    return null;
  };
  let hot: string | null = null;
  const glow = (id: string | null) => {
    if (id === hot) return;
    for (const m of hits) {
      const c = (m.userData.cables as string[])[0];
      if (c === hot) m.material.emissive.setHex(0);
      if (c === id) m.material.emissive.setHex(0x3040c0);
    }
    hot = id;
    canvas.style.cursor = id ? "pointer" : "";
    canvas.title = id ? (cableOf.get(id)?.name ?? "") : "";
    stage.render();
  };
  let mouse: [number, number] | null = null;
  let asked = 0;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    mouse = [e.clientX, e.clientY];
    if (e.buttons) return glow(null);
    asked ||= requestAnimationFrame(() => {
      asked = 0;
      if (mouse) glow(wireAt(...mouse, 3));
    });
  };
  const onLeave = () => {
    mouse = null;
    glow(null);
  };
  let down: [number, number] | null = null;
  let fingers = 0;
  const onDown = (e: PointerEvent) => {
    fingers = e.isPrimary ? 1 : fingers + 1;
    down = fingers === 1 && e.button === 0 ? [e.clientX, e.clientY] : null;
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    const mouseUp = e.pointerType === "mouse";
    if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > (mouseUp ? 4 : 10)) return;
    const cable = wireAt(e.clientX, e.clientY, mouseUp ? 4 : 9);
    on.pick(cable ? { cable } : null);
  };
  const noMenu = (e: Event) => e.preventDefault();
  // Y hides the part under the mouse, Shift+Y brings the last one back, as in every 3D view here.
  const hidden: [THREE.InstancedMesh, number, THREE.Matrix4][] = [];
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== "KeyY" || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
    if (e.shiftKey) {
      const g = hidden.pop();
      if (!g) return;
      g[0].setMatrixAt(g[1], g[2]);
      g[0].instanceMatrix.needsUpdate = true;
      return stage.render();
    }
    if (!mouse) return;
    aim(...mouse);
    const h = ray.intersectObjects(parts.filter((m) => m.visible), false)[0];
    if (!h || h.instanceId === undefined) return;
    const m = h.object as THREE.InstancedMesh;
    const was = new THREE.Matrix4();
    m.getMatrixAt(h.instanceId, was);
    hidden.push([m, h.instanceId, was]);
    m.setMatrixAt(h.instanceId, new THREE.Matrix4().makeScale(0, 0, 0));
    m.instanceMatrix.needsUpdate = true;
    stage.render();
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("contextmenu", noMenu);
  window.addEventListener("keydown", onKey);

  // Names follow every drawn frame; where two would overlap, the one that matters more stays.
  const at = new THREE.Vector3();
  stage.beforeRender.push(() => {
    stage.camera.updateMatrixWorld();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const near = tools.pose().half * 1000 * Math.min(1, w / h / 1.5); // millimetres, half the view
    const step = now.step === null ? null : data.steps[now.step];
    const focus = !!step && !step.all && step.c.length > 0;
    const isHot = (l: Label) => (now.pick ? (l.box ? l.box === now.pick.box : !l.num && !!l.cable && now.pick.cables.includes(l.cable)) : focus && !l.num && !!l.cable && stepOf(l.cable) === now.step);
    const rank = (l: Label) => (isHot(l) ? 0 : l.num ? 1 : l.box ? 2 : 3);
    const used: [number, number, number][] = [];
    for (const l of [...labels].sort((a, b) => rank(a) - rank(b))) {
      const p = at.copy(l.at).multiplyScalar(0.001).applyMatrix4(stage.root.matrixWorld).project(stage.camera);
      const hotNow = isHot(l);
      let show = p.z < 1 && Math.abs(p.x) < 1.02 && Math.abs(p.y) < 1.02;
      if (l.cable && (stateOf(stepOf(l.cable)) !== "full" || (now.pick && !now.pick.cables.includes(l.cable)))) show = false;
      if (l.num && near > 300) show = false;
      if (l.cable && !l.num && !hotNow && near > 200) show = false;
      const x = ((p.x + 1) / 2) * w;
      const y = ((1 - p.y) / 2) * h;
      if (show) {
        const wide = l.num ? 9 : (l.e.textContent?.length ?? 0) * 3.4 + 7;
        if (used.some((u) => Math.abs(u[0] - x) < u[2] + wide && Math.abs(u[1] - y) < (l.num ? 15 : 19))) show = false;
        else used.push([x, y, wide]);
      }
      l.e.style.display = show ? "" : "none";
      l.e.classList.toggle("hot", hotNow);
      if (show) l.e.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
    }
  });

  tools.setPose({ target: [0, 0.2, 0], dir: [0, 1, 0.001], half: 0.6, projection: tools.projection() }, false);
  paint();

  return {
    tools,
    show: (s) => {
      now = s;
      paint();
    },
    go,
    whole: () => tools.view("fit"),
    top,
    frame,
    lift,
    dispose: () => {
      cancelAnimationFrame(asked);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("contextmenu", noMenu);
      window.removeEventListener("keydown", onKey);
      names.remove();
      cam.dispose();
      for (const g of shapes) g.dispose();
      for (const m of parts) m.dispose();
      for (const m of lit) {
        m.geometry.dispose();
        m.material.dispose();
      }
      for (const m of [...Object.values(SEE), ...Object.values(SOLID)]) m.dispose();
      stage.dispose();
    },
  };
}
