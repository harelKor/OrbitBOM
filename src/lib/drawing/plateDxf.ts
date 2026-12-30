import "server-only";
import { type schema } from "@/db";
import { flatMesh } from "@/lib/model/part";
import { fineShape, notNow, shapeMesh } from "@/lib/model/shopShape";
import { madeFrom } from "@/lib/versions/madeFrom";
import { getObject, objectExists, putObject, storageConfigured } from "@/lib/storage/r2";
import { isRough, writeDxf } from "./dxf";
import { flattenMesh, type FlatPlate } from "./flatten";

// A plate's flat 1:1 DXF (the part laid on its back face, pockets up, long side level). Made from
// the part's cached 3D mesh, so usually no Onshape calls; an Onshape sheet metal part is drawn from
// its flat pattern's mesh instead (Onshape won't translate a flat body to DXF, spike 2026-11-04).
// Kept in R2 per part revision: downloading it again, or in a batch zip, reads the stored file.

export const PLATE_DXF_VERSION = 4; // bump when the DXF output changes, so every file is made again. 4: free curves and shallow arcs from a finer mesh

type Row = { part: typeof schema.parts.$inferSelect; robotId: string; assemblyUrl: string | null };
type Member = { id: string; onshapeConnected: boolean };

export class PlateDxfError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export function plateDxfName(part: Row["part"], qty?: number) {
  const name = (part.displayName ?? part.onshapeName ?? "part").replace(/[^\w.\- ]+/g, "_");
  return `${part.partNumber ? `${part.partNumber} ` : ""}${name}${qty && qty > 1 ? `_qty${qty}` : ""}.dxf`;
}

// The face a member chose to lay the plate on in a batch's Auto Layout (its outward normal), else
// the pockets-up rule. Stored apart per face, so each is made once.
type Down = [number, number, number] | null | undefined;
const faceTag = (down: Down) => (down ? `.f${down.map((n) => Math.round(n * 1000)).join("_")}` : "");

export function plateDxfKey(row: Row, fab: boolean, down?: Down): string | null {
  const from = madeFrom(row.part, fab);
  if (!from) return null;
  const { rev, flatPartId } = from;
  return rev ? `exports/${row.part.id}/${rev}.${flatPartId ? `flat${PLATE_DXF_VERSION}${faceTag(down)}` : `plate${PLATE_DXF_VERSION}${faceTag(down)}`}.dxf` : null;
}

// The DXF text, from R2 when it's stored, else made (and stored when the part has a revision).
// `down`: the face chosen in Auto Layout (for sheet metal, which side of its flat pattern).
// `_deadline` is kept for callers: making a DXF is now one mesh read at most, well inside it.
export async function plateDxf(row: Row, member: Member, fab: boolean, _deadline: number, down?: Down): Promise<string> {
  if (!madeFrom(row.part, fab)) throw new PlateDxfError("This part isn't from Onshape.");
  const key = storageConfigured() ? plateDxfKey(row, fab, down) : null;
  if (key && (await objectExists(key))) {
    const res = await getObject(key);
    if (res) return res.text();
  }
  const { text, rough } = await makeDxf(row, member, fab, down);
  // Not kept while its curves are the 3D model's: the next download tries for the finer shape again.
  if (key && !rough) await putObject(key, new TextEncoder().encode(text), "image/vnd.dxf");
  return text;
}

async function makeDxf(row: Row, member: Member, fab: boolean, down: Down): Promise<{ text: string; rough: boolean }> {
  const drawn = (flat: FlatPlate, rough = false) => ({ text: writeDxf(flat.loops.map((l) => l.pts)), rough });
  const curved = (flat: FlatPlate) => isRough(flat.loops.map((l) => l.pts));
  if (madeFrom(row.part, fab)?.flatPartId) {
    // Onshape sheet metal: its flat pattern (bends unfolded, Onshape's own bend allowance).
    const got = await flatMesh(row, member, { fab });
    if (!got) throw new PlateDxfError("This part's flat pattern isn't available.");
    const flat = flattenMesh(got.mesh.positions, got.mesh.indices, 1000, down);
    if (!flat) throw new PlateDxfError("This part's flat pattern couldn't be read.");
    if (got.fine || !curved(flat)) return drawn(flat);
    const finer = await flatMesh(row, member, { fab, finer: true }).catch(notNow);
    const better = finer && flattenMesh(finer.mesh.positions, finer.mesh.indices, 1000, down);
    return better ? drawn(better) : drawn(flat, true);
  }
  // The 3D model's mesh when it is of that very state, else read from Onshape once (shopShape.ts).
  const shape = await shapeMesh(row, member, fab);
  if (!shape) throw new PlateDxfError("This part's 3D shape isn't available.");
  const flat = flattenMesh(shape.mesh.positions, shape.mesh.indices, 1000, down);
  // A plate is thin next to its outline (as the drawings' reader decides).
  if (!flat || flat.thickness > 0.25 * Math.min(flat.size[0], flat.size[1])) {
    throw new PlateDxfError("This part isn't a flat plate, so it has no flat DXF. Download its STEP instead.");
  }
  if (shape.fine || !curved(flat)) return drawn(flat);
  const finer = await fineShape(row, member, fab);
  const better = finer && flattenMesh(finer.mesh.positions, finer.mesh.indices, 1000, down);
  return better ? drawn(better) : drawn(flat, true);
}
