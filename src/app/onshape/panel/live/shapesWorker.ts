// Heavy work for drawing over Onshape's model, off the page's thread: reading kept mesh files (from the browser's
// cache when it has them, as the 3D viewer does) and measuring how close two parts are.
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { meshFile } from "@/components/viewer/meshCache";
import { edgePositions } from "@/lib/model/edges";
import { decodeMeshes, type Appearance, type Paint } from "@/lib/model/mesh";
import { smallestGap } from "@/lib/panel/gap";
import { ROUND_MM } from "@/lib/panel/near";

export type Kept = { positions: Float32Array; index: Uint32Array; edges: Float32Array; look?: Appearance; paint?: Paint[] }; // `look`: its colour in the CAD; `paint`: its faces painted another
export type FileAt = { url: string; key: string };
// A neighbour's part near the picked one: its file, part id, and where it stands (4x4 row-major, metres).
export type NearPart = FileAt & { id: string; partId: string; t: number[] };
export type Near = { id: string; mm: number; a: [number, number, number]; b: [number, number, number] }; // the two closest points, mm
export type Job =
  | ({ kind: "file"; n: number } & FileAt)
  | { kind: "near"; n: number; part: { positions: Float32Array; index: Uint32Array; t: number[] }; others: NearPart[]; most: number };
export type Reply = { n: number; shapes?: [string, Kept][]; near?: Near[]; done?: boolean; failed?: string };

const post = (m: Reply, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);

async function read({ url, key }: FileAt) {
  const gz = await meshFile(url, key);
  return decodeMeshes(await new Response(new Response(gz).body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

const geometryOf = (positions: Float32Array, index: Uint32Array) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions.slice(), 3));
  g.setIndex(new THREE.BufferAttribute(index.slice(), 1));
  g.boundsTree = new MeshBVH(g);
  return g;
};

self.onmessage = async (e: MessageEvent<Job>) => {
  const job = e.data;
  try {
    if (job.kind === "file") {
      const shapes = (await read(job)).map((m): [string, Kept] => {
        const positions = m.positions.slice(); // of its own: decodeMeshes gives views into the file
        return [m.partId, { positions, index: m.indices.slice(), edges: edgePositions(positions, m.indices), look: m.appearance, paint: m.paint }];
      });
      return post({ n: job.n, shapes }, shapes.flatMap(([, k]) => [k.positions.buffer, k.index.buffer, k.edges.buffer]));
    }
    // The nearest first (by their boxes, as they came), each answer sent as soon as it's known.
    const part = geometryOf(job.part.positions, job.part.index);
    const files = new Map<string, Awaited<ReturnType<typeof read>>>();
    const shapes = new Map<string, THREE.BufferGeometry>();
    const found: Near[] = [];
    for (const o of job.others) {
      const id = `${o.key}#${o.partId}`;
      if (!shapes.has(id)) {
        if (!files.has(o.key)) files.set(o.key, await read(o));
        const m = files.get(o.key)!.find((x) => x.partId === o.partId);
        if (!m) continue;
        shapes.set(id, geometryOf(m.positions, m.indices));
      }
      // Nothing further than the last one already shown is worth finishing.
      const worst = found.length >= job.most ? found[job.most - 1].mm : ROUND_MM;
      const gap = smallestGap(part, job.part.t, shapes.get(id)!, o.t, worst);
      if (!gap) continue;
      found.push({ id: o.id, ...gap });
      found.sort((a, b) => a.mm - b.mm);
      found.length = Math.min(found.length, job.most);
      post({ n: job.n, near: found });
    }
    post({ n: job.n, near: found, done: true });
  } catch (err) {
    post({ n: job.n, failed: err instanceof Error ? err.message : String(err) });
  }
};
