"use client";

import type { RobotModel } from "@/lib/model/build";
import type { Shape, WorkerJob, WorkerReply } from "@/components/viewer/meshWorker";
import type { DrawItem, DrawShape } from "@/lib/panel/bridge";

// OrbitParts' kept meshes, ready to be drawn over Onshape's model (extension/onshape.js). Read from R2 through the
// viewer's own worker and the browser's cache; no Onshape calls.
type Kept = { positions: Float32Array; index: Uint32Array; edges: Float32Array };
const files = new Map<string, Promise<Map<string, Kept>>>(); // by the file's key: a mesh file never changes
const KEEP = 60;

function readFile(url: string, key: string): Promise<Map<string, Kept>> {
  const had = files.get(key);
  if (had) return had;
  const made = new Promise<Map<string, Kept>>((ok, no) => {
    const worker = new Worker(new URL("../../../../components/viewer/meshWorker.ts", import.meta.url), { type: "module" });
    const end = (fn: () => void) => {
      worker.terminate();
      fn();
    };
    worker.onerror = () => end(() => no(new Error("A 3D file couldn't be read.")));
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.kind === "failed") end(() => no(new Error(m.error)));
      if (m.kind === "studio") end(() => ok(new Map(m.shapes.map((s: Shape) => [s.partId, { positions: s.positions, index: s.index, edges: s.edges }]))));
    };
    worker.postMessage({ kind: "studio", id: 0, url: new URL(url, location.href).href, key } satisfies WorkerJob);
  });
  files.set(key, made);
  made.catch(() => files.delete(key)); // asked again next time
  if (files.size > KEEP) files.delete(files.keys().next().value!);
  return made;
}

export type Look = Extract<DrawItem, { mask?: false }> extends infer T ? Omit<T & object, "shape" | "t"> | { mask: true } : never;

// A kept model's parts as shapes and items. `look`: how each placed part is drawn, or null to leave it out (its file is
// then not even read). `at`: where the model stands in the open tab, when that isn't the same frame (4x4 row-major, metres).
// Each call gives fresh copies of the numbers: sending a drawing hands them over.
export async function drawingOf(model: Pick<RobotModel, "studios" | "keys" | "placements">, look: (p: RobotModel["placements"][number]) => Look | null, at?: number[]): Promise<{ shapes: DrawShape[]; items: DrawItem[]; failed: number }> {
  const wanted = model.placements.flatMap((p) => {
    const l = model.studios[p.s] ? look(p) : null;
    return l ? [{ p, l }] : [];
  });
  const studios = [...new Set(wanted.map((w) => w.p.s))];
  const read = new Map(await Promise.all(studios.map(async (s) => [s, await readFile(model.studios[s]!, model.keys[s]).catch(() => null)] as const)));
  const shapes = new Map<string, DrawShape>();
  const items: DrawItem[] = [];
  for (const { p, l } of wanted) {
    const partId = p.k.slice(p.k.lastIndexOf(":") + 1);
    const mesh = read.get(p.s)?.get(partId);
    if (!mesh) continue;
    const id = `${model.keys[p.s]}#${partId}`;
    if (!shapes.has(id)) shapes.set(id, { id, positions: mesh.positions.slice(), index: mesh.index.slice(), edges: mesh.edges.slice() });
    items.push({ ...l, shape: id, t: at ? multiply(at, p.t) : p.t } as DrawItem);
  }
  return { shapes: [...shapes.values()], items, failed: [...read.values()].filter((x) => !x).length };
}

// 4x4, row-major.
export function multiply(a: readonly number[], b: readonly number[]): number[] {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[(i >> 2) * 4 + k] * b[k * 4 + (i % 4)], 0));
}
