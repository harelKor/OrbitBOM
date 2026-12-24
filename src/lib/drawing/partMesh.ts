import "server-only";
import { gunzipSync } from "node:zlib";
import { partKey } from "@/lib/model/assembly";
import { builtStudios } from "@/lib/model/build";
import { decodeMeshes, type Mesh } from "@/lib/model/mesh";
import { partModelFile } from "@/lib/model/part";
import { getObject, storageConfigured } from "@/lib/storage/r2";
import type { Body } from "./brep";

type PartRow = { id: string; thumbnailRev: string | null; sourceDid: string | null; sourceEid: string | null; onshapePartId: string | null };

// Parts' meshes from the 3D model OrbitParts keeps in R2, by part id: what isometrics, back views and
// sections are worked out from on the server. Never an Onshape call: a part the model doesn't have
// is left out.
export async function keptMeshes(robotId: string, rows: PartRow[]): Promise<Map<string, Mesh>> {
  const out = new Map<string, Mesh>();
  if (!storageConfigured() || !rows.length) return out;
  const studios = await builtStudios(robotId);
  const byFile = new Map<string, PartRow[]>();
  for (const p of rows) {
    const file = p.sourceDid && p.sourceEid && p.onshapePartId ? studios.get(partKey(p.sourceDid, p.sourceEid, p.onshapePartId)) : undefined;
    const from = file ?? (p.thumbnailRev ? partModelFile(p) : null);
    if (from) byFile.set(from, [...(byFile.get(from) ?? []), p]);
  }
  // One file at a time: a Part Studio's can be tens of MB unpacked, on a small server.
  for (const [file, wanted] of byFile) {
    const res = await getObject(file).catch(() => null);
    if (!res) continue;
    const raw = gunzipSync(new Uint8Array(await res.arrayBuffer()));
    const meshes = decodeMeshes(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
    for (const p of wanted) {
      const m = meshes.find((x) => x.partId === p.onshapePartId);
      if (m) out.set(p.id, m);
    }
  }
  return out;
}

// Whether a mesh is of the same shape as the drawing's geometry (the model may be a version behind):
// their boxes agree within what the mesh's flats take off a round face.
export function sameShape(mesh: Pick<Mesh, "positions">, body: Body): boolean {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const grow = (i: number, x: number) => {
    if (x < box[i]) box[i] = x;
    if (x > box[i + 3]) box[i + 3] = x;
  };
  for (let i = 0; i < mesh.positions.length; i++) grow(i % 3, mesh.positions[i] * 1000);
  const own = [...box];
  box.fill(Infinity, 0, 3).fill(-Infinity, 3);
  for (const e of body.edges) for (const p of e) p.forEach((x, i) => grow(i, x));
  return box.every((x, i) => Math.abs(x - own[i]) < 0.6);
}
