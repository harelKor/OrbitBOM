"use client";

import * as THREE from "three";
import { MeshBVH, type SerializedBVH } from "three-mesh-bvh";
import type { WorkerJob, WorkerReply } from "@/components/viewer/meshWorker";
import type { SceneTools } from "@/components/viewer/types";
import type { RobotModel } from "@/lib/model/build";

// What Suggest's graph (graph.ts) reads off a 3D view, from the kept model's files with no view drawn: inside
// Onshape the model on screen is Onshape's own. Loaded when Suggest is pressed: it brings three.js.
const AT_ONCE = 3;

type Studio = Map<string, THREE.BufferGeometry>; // part id → its mesh, with its BVH and round faces

// The whole Part Studio, or null when its file couldn't be read.
function readStudio(url: string, key: string): Promise<Studio | null> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("../viewer/meshWorker.ts", import.meta.url), { type: "module" });
    const out: Studio = new Map();
    const end = (s: Studio | null) => {
      worker.terminate();
      resolve(s);
    };
    worker.onerror = () => end(null);
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.kind === "failed") return end(null);
      if (m.kind === "studio") {
        for (const sh of m.shapes) {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(sh.positions, 3));
          g.setAttribute("normal", new THREE.BufferAttribute(sh.normals, 3));
          g.setIndex(new THREE.BufferAttribute(sh.index, 1));
          g.boundsTree = MeshBVH.deserialize({ version: 1, roots: sh.bvh, index: sh.index, indirectBuffer: null } as SerializedBVH, g, { setIndex: false }); // as viewer/load.ts
          out.set(sh.partId, g);
        }
        worker.postMessage({ kind: "topology", id: 0 } satisfies WorkerJob);
      }
      if (m.kind === "topology") {
        [...out.values()].forEach((g, i) => (g.userData.topology = m.topology[i]));
        end(out);
      }
    };
    worker.postMessage({ kind: "studio", id: 0, url: new URL(url, location.href).href, key } satisfies WorkerJob);
  });
}

// Null: none of its files could be read.
export async function modelTools(model: RobotModel, progress: (text: string) => void): Promise<Pick<SceneTools, "whenLoaded" | "checkParts" | "groupOf"> | null> {
  const used = [...new Set(model.placements.map((p) => p.s))].filter((s) => model.studios[s]);
  const files = new Map<number, Studio>();
  const queue = [...used];
  let done = 0;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
        const f = await readStudio(model.studios[s]!, model.keys[s]);
        if (f) files.set(s, f);
        progress(`Reading the 3D model ${++done}/${used.length}`);
      }
    }),
  );
  if (!files.size) return null;
  const copies = model.placements.flatMap((p) => {
    const geometry = files.get(p.s)?.get(p.k.slice(p.k.lastIndexOf(":") + 1));
    return geometry ? [{ p, geometry, matrix: new THREE.Matrix4().fromArray(p.t).transpose() }] : []; // kept row by row
  });
  const bodies = new Map<number, { m: number; i: number }[]>();
  copies.forEach(({ p }, m) => p.b !== undefined && bodies.set(p.b, [...(bodies.get(p.b) ?? []), { m, i: 0 }]));
  return {
    whenLoaded: async () => {},
    checkParts: () => copies.map(({ p, geometry, matrix }, m) => ({ key: p.k, g: p.g ?? 0, geometry, matrix, m, i: 0 })),
    groupOf: (c) => bodies.get(copies[c.m].p.b ?? -1) ?? [c],
  };
}
