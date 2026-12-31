// Stored Part Studio files read into meshes without drawing them, for checks that compare two
// states of a model in the browser (the Commit window's warnings, a system page's "Since BOM V…"
// colours; Harel, 2026-12-31). The 3D viewer's own mesh worker does the work (meshWorker.ts: from
// the browser's cache when it has the file, decoded off the page's thread, a BVH per part), so a file
// the viewer already drew isn't downloaded again.
import * as THREE from "three";
import { MeshBVH, type SerializedBVH } from "three-mesh-bvh";
import type { WorkerJob, WorkerReply } from "@/components/viewer/meshWorker";

// A file's parts by Onshape part id; a file that couldn't be read is left out.
export type StudioShapes = Map<number, Map<string, THREE.BufferGeometry>>;

const newWorker = () => new Worker(new URL("../viewer/meshWorker.ts", import.meta.url), { type: "module" });

export function loadStudioShapes(files: { s: number; url: string; key: string | null }[], progress?: (done: number, total: number) => void): { done: Promise<StudioShapes>; stop: () => void } {
  const out: StudioShapes = new Map();
  const queue = [...files];
  const workers: Worker[] = [];
  let stopped = false;
  let left = files.length;
  const done = new Promise<StudioShapes>((resolve) => {
    if (!left) return resolve(out);
    const counted = () => {
      progress?.(files.length - --left, files.length);
      if (!left) {
        workers.forEach((w) => w.terminate());
        resolve(out);
      }
    };
    const next = (w: Worker) => {
      const job = queue.shift();
      if (!job || stopped) return;
      w.postMessage({ kind: "studio", id: job.s, url: new URL(job.url, location.href).href, key: job.key } satisfies WorkerJob);
    };
    const cores = navigator.hardwareConcurrency || 2;
    let live = Math.max(1, Math.min(3, cores - 1, files.length));
    for (let i = 0, n = live; i < n; i++) {
      const w = newWorker();
      workers.push(w);
      let current: number | null = null;
      const send = () => {
        current = queue[0]?.s ?? null;
        next(w);
      };
      w.onmessage = (e: MessageEvent<WorkerReply>) => {
        const msg = e.data;
        if (stopped || (msg.kind !== "studio" && msg.kind !== "failed")) return;
        if (msg.kind === "studio") {
          const parts = new Map<string, THREE.BufferGeometry>();
          for (const sh of msg.shapes) {
            const g = new THREE.BufferGeometry();
            g.setAttribute("position", new THREE.BufferAttribute(sh.positions, 3));
            g.setIndex(new THREE.BufferAttribute(sh.index, 1));
            g.boundsTree = MeshBVH.deserialize({ version: 1, roots: sh.bvh, index: sh.index, indirectBuffer: null } as SerializedBVH, g, { setIndex: false });
            parts.set(sh.partId, g);
          }
          out.set(msg.id, parts);
        }
        counted();
        send();
      };
      // A worker that dies: its file counts as unread, a fresh one would only die the same way.
      w.onerror = (e) => {
        e.preventDefault?.();
        w.terminate();
        live--;
        if (stopped || current === null) return;
        current = null;
        counted();
        // The last one gone: what's still queued can't be read either.
        if (!live) {
          const rest = queue.splice(0);
          for (let i = 0; i < rest.length; i++) counted();
        }
      };
      send();
    }
  });
  return {
    done,
    stop: () => {
      stopped = true;
      workers.forEach((w) => w.terminate());
    },
  };
}

// A placement's part id: after the last ":" of its key, or its mesh's own (ViewerModel `m`).
export const partIdOf = (k: string, m?: string) => {
  const base = k.split("#")[0];
  return m ?? base.slice(base.lastIndexOf(":") + 1);
};

// Placements' transforms are row-major (as load.ts sets them).
export const matrixOf = (t: number[]) => new THREE.Matrix4().set(t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], t[9], t[10], t[11], t[12], t[13], t[14], t[15]);

// A mesh's shape as a short fingerprint (its points and triangles, as load.ts's shapeSig): the same
// export of the same shape gives the same arrays.
const sigs = new WeakMap<THREE.BufferGeometry, string>();
export function geometrySig(geo: THREE.BufferGeometry): string {
  let sig = sigs.get(geo);
  if (sig) return sig;
  const pos = geo.getAttribute("position").array as Float32Array;
  const bits = new Uint32Array(pos.buffer, pos.byteOffset, pos.length);
  let h = 0x811c9dc5;
  for (let i = 0; i < bits.length; i++) h = Math.imul(h ^ bits[i], 0x01000193);
  const index = geo.getIndex()?.array;
  if (index) for (let i = 0; i < index.length; i++) h = Math.imul(h ^ index[i], 0x01000193);
  sig = `${bits.length}:${(h >>> 0).toString(36)}`;
  sigs.set(geo, sig);
  return sig;
}
