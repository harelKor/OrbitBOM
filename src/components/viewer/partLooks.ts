// Scan's looks of the BOM parts (lib/recognize/parts.ts), read off the 3D model's own meshes: each shape is drawn
// from 24 sides, plain grey on white and laid level, and Scan's eye turns every drawing into a look. Done once per
// shape for the whole team, in the idle time of a CAD member's browser with a graphics chip, after it has drawn the
// part pictures (pictures.ts); the robots from before are caught up the same way, one shape after another. No
// Onshape calls: the meshes are the kept 3D model's.
import * as THREE from "three";
import { eyeState, look, onEye, openEye, restEye } from "@/components/inventory/scan/eye";
import { scanBusy } from "@/components/scan/busy";
import type { LooksJob } from "@/lib/data/partLooks";
import type { Mesh } from "@/lib/model/mesh";
import { meshRev } from "@/lib/model/meshRev";
import { EYE_SIZE } from "@/lib/recognize/eye";
import type { Look } from "@/lib/recognize/looks";
import { levelOf, packViews, partViews, shapeOf, sidesOf, type Vec3 } from "@/lib/recognize/parts";
import { studioFiles } from "./pictures";

const DRAWN = 448; // px: twice the eye's square, for smooth edges
const FAR = 6; // the camera's distance, in half-diagonals of the part, like a phone's over a part
const SEND_AT = 8;
const AT_ONCE = 8; // views read together: three times as quick, and no long hold on the graphics chip
const START_MS = 15_000; // the page's own work first
const REST = 60; // ms between shapes, so the page stays quick

const VERTEX = "varying vec3 at; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); at = p.xyz; gl_Position = projectionMatrix * p; }";
// Flat faces, lit from the camera's upper left.
const FRAGMENT = `varying vec3 at;
void main() {
  vec3 n = normalize(cross(dFdx(at), dFdy(at)));
  if (n.z < 0.0) n = -n;
  float light = 0.5 + 0.5 * max(0.0, dot(n, normalize(vec3(-0.4, 0.6, 0.75))));
  gl_FragColor = vec4(pow(vec3(0.76, 0.77, 0.8) * light, vec3(0.85)), 1.0);
}`;

export function createShapeDrawer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(DRAWN, DRAWN, false);
  renderer.setClearColor(0xffffff, 0);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide });
  const camera = new THREE.PerspectiveCamera();
  const canvas = (n: number) => {
    const c = document.createElement("canvas");
    c.width = c.height = n;
    return c.getContext("2d", { willReadFrequently: true })!;
  };
  const flat = canvas(DRAWN);
  const small = canvas(EYE_SIZE);
  small.imageSmoothingQuality = "high";
  const mask = new Float32Array(DRAWN * DRAWN);

  return {
    // The part's 24 drawings, and its sides in mm, longest first.
    draw(meshes: Mesh[]): { views: Uint8ClampedArray[]; size: number[] } | null {
      const scene = new THREE.Scene();
      const geometries = meshes.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        scene.add(new THREE.Mesh(g, material));
        return g;
      });
      try {
        const box = new THREE.Box3().setFromObject(scene);
        if (box.isEmpty()) return null;
        const sides = box.getSize(new THREE.Vector3()).toArray() as Vec3;
        const centre = box.getCenter(new THREE.Vector3());
        const r = Math.hypot(...sides) / 2;
        const views: Uint8ClampedArray[] = [];
        for (const d of partViews(sides)) {
          const dir = new THREE.Vector3(...d);
          camera.fov = (2 * Math.asin(1 / FAR) * 180) / Math.PI;
          camera.near = r * (FAR - 1.2);
          camera.far = r * (FAR + 1.2);
          camera.position.copy(centre).addScaledVector(dir, -r * FAR);
          if (Math.abs(dir.z) < 0.95) camera.up.set(0, 0, 1);
          else camera.up.set(1, 0, 0);
          camera.lookAt(centre);
          camera.clearViewOffset();
          camera.updateProjectionMatrix();
          renderer.render(scene, camera);
          flat.clearRect(0, 0, DRAWN, DRAWN);
          flat.drawImage(renderer.domElement, 0, 0);
          const px = flat.getImageData(0, 0, DRAWN, DRAWN).data;
          for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] / 255;
          const l = levelOf(mask, DRAWN, DRAWN);
          if (!l) {
            // A thin panel's edge is a hair from here: the view before it stands in, so there are still 24.
            if (!views.length) return null;
            views.push(views[views.length - 1].slice());
            continue;
          }
          // Drawn again close up: turned so its long side is level, only the square that holds it.
          camera.rotateZ(-l.angle);
          const x = l.cx - DRAWN / 2;
          const y = l.cy - DRAWN / 2;
          const c = Math.cos(l.angle);
          const s = Math.sin(l.angle);
          camera.setViewOffset(DRAWN, DRAWN, DRAWN / 2 + x * c + y * s - l.side / 2, DRAWN / 2 - x * s + y * c - l.side / 2, l.side, l.side);
          renderer.render(scene, camera);
          small.fillStyle = "#fff";
          small.fillRect(0, 0, EYE_SIZE, EYE_SIZE);
          small.drawImage(renderer.domElement, 0, 0, EYE_SIZE, EYE_SIZE);
          views.push(small.getImageData(0, 0, EYE_SIZE, EYE_SIZE).data);
        }
        return { views, size: sidesOf(meshes.map((m) => m.positions), sides).map((v) => Math.max(0.1, Math.round(v * 10_000) / 10)) };
      } finally {
        geometries.forEach((g) => g.dispose());
      }
    },
    dispose() {
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

// A computer whose browser runs the eye on its graphics chip: on a processor a robot would take an hour, and a
// phone's battery isn't ours to spend.
async function fitForIt(): Promise<boolean> {
  if (window.top !== window.self || !matchMedia("(pointer: fine)").matches) return false;
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  const gpu = (navigator as { gpu?: { requestAdapter(o?: object): Promise<{ features: Set<string> } | null> } }).gpu;
  return !!(await gpu?.requestAdapter({ powerPreference: "high-performance" }).catch(() => null))?.features.has("shader-f16");
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const idle = () => new Promise<void>((r) => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => r(), { timeout: 4000 }) : setTimeout(r, 200)));

// The eye open on the graphics chip, or false when this device can't.
function eyeReady(): Promise<boolean> {
  openEye();
  return new Promise((done) => {
    const check = () => {
      const s = eyeState();
      if (s.kind === "loading") return false;
      off();
      done(s.kind === "ready" && s.chip === "gpu");
      return true;
    };
    let off = () => {};
    if (!check()) off = onEye(() => void check());
  });
}

let running = false;
let unfit = false; // not this browser's to do: not tried again this visit
const unreadable = new Set<string>(); // shapes that couldn't be read: neither are they

// Reads what's missing, `robotId`'s shapes first, then the other robots'. Never throws, never in a hurry.
export async function fillPartLooks(robotId: string): Promise<void> {
  if (running || unfit) return;
  running = true;
  let opened = false;
  try {
    await wait(START_MS);
    if (!(await fitForIt())) return void (unfit = true);
    const skip: string[] = [];
    for (;;) {
      const q = new URLSearchParams({ robot: robotId, skip: skip.join(",") });
      const res = await fetch(`/api/parts/looks/todo?${q}`);
      if (!res.ok) return;
      const job = (await res.json()) as LooksJob | null;
      if (!job) return; // all read
      job.parts = job.parts.filter((p) => !unreadable.has(p.shape));
      if (job.parts.length) {
        opened = true;
        if (!(await readShapes(job))) return;
      }
      skip.push(job.robotId); // what couldn't be read of it waits for another visit
    }
  } catch (err) {
    console.warn("Reading shapes for Scan stopped", err);
  } finally {
    running = false;
    if (opened && !scanBusy()) restEye(); // a camera that's open closes it itself
  }
}

// False: the eye or the connection gave up.
async function readShapes(job: LooksJob): Promise<boolean> {
  const files = studioFiles(job);
  const drawer = createShapeDrawer();
  let batch: { shape: string; size: number[]; looks: string }[] = [];
  const flush = async () => {
    if (!batch.length) return true;
    const shapes = batch;
    batch = [];
    const r = await fetch("/api/parts/looks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ shapes }) }).catch(() => null);
    return !!r?.ok;
  };
  try {
    for (const part of job.parts) {
      while (document.hidden || scanBusy()) await wait(1000);
      await idle();
      if (!(await eyeReady())) {
        unfit = true;
        await flush();
        return false;
      }
      const file = await files(part.s).catch(() => null);
      if (!file) continue;
      const meshes = file.get(part.partId);
      // The picture is of an older mesh: its new name comes with its new picture.
      if (!meshes || shapeOf(await meshRev(meshes)) !== part.shape) {
        unreadable.add(part.shape);
        continue;
      }
      const drawn = drawer.draw(meshes);
      if (!drawn) {
        unreadable.add(part.shape);
        continue;
      }
      const looks: Look[] = [];
      for (let k = 0; k < drawn.views.length; k += AT_ONCE) looks.push(...((await look(drawn.views.slice(k, k + AT_ONCE)))?.vecs ?? []));
      if (looks.length < drawn.views.length) continue;
      batch.push({ shape: part.shape, size: drawn.size, looks: packViews(looks) });
      if (batch.length >= SEND_AT && !(await flush())) return false;
      await wait(REST);
    }
    return await flush();
  } finally {
    drawer.dispose();
  }
}
