// Scan's mat in the background (plan/scan-2.md), bundled to public/scan/mat.js (scripts/build-workers.mjs): finds the
// mat in a frame and the part on it, measures the part, and holds the robots' shapes against it. It also reads
// those shapes off the 3D model, in a CAD member's browser (viewer/partShapes.ts).
import { cutOut, type Cut } from "./cut";
import { couldBe, fitShapes, footprint, type Candidate, type Indexed } from "./fit";
import type { MatAsk, MatSay } from "./matTalk";
import type { ShapeRow } from "./parts";
import { locate, project, type Camera } from "./pose";
import { packMesh, packSkin, readShape, unpackMesh, unpackSkin, type LightMesh } from "./shape";
import { measure } from "./size";
import { findTags, greyOf } from "./tags";

const say = (m: MatSay, move: Transferable[] = []) => (postMessage as (m: MatSay, move: Transferable[]) => void)(m, move);

let index: Indexed[] = [];
let last: { cut: Cut; cam: Camera } | null = null; // the part looked at closely
let could: Candidate[] = [];
const meshes = new Map<string, LightMesh>(); // had already, this visit

function look(m: Extract<MatAsk, { kind: "look" }>) {
  const tags = findTags(greyOf(m.rgba, m.w, m.h));
  const seen = locate(tags, m.w, m.h);
  if (!seen) return say({ kind: "look", id: m.id, mat: null, tags: tags.length, why: null, part: null });
  const { mat, camera: cam } = seen;
  const cut = cutOut(m.rgba, m.w, m.h, mat, cam);
  if ("why" in cut) return say({ kind: "look", id: m.id, mat: mat.id, tags: tags.length, why: cut.why, part: null });
  const f = footprint(cut, cam);
  if (m.fine) last = { cut, cam };
  const size: [number, number] = [f.b, f.a];
  say(
    {
      kind: "look",
      id: m.id,
      mat: mat.id,
      tags: tags.length,
      why: null,
      part: {
        mat: mat.id, x: cut.x, y: cut.y, k: cut.k, w: cut.w, h: cut.h, mask: cut.part,
        outline: cut.outline, cutOff: cut.cutOff, size, at: [f.cx, f.cy], middle: project(cam, f.cx, f.cy, 0),
        cam, measured: m.fine ? measure(cut, cam) : null,
      },
    },
    [cut.part.buffer].filter(() => !m.fine), // the close look is needed again for the shapes
  );
}

addEventListener("message", (e: MessageEvent<MatAsk>) => {
  const m = e.data;
  try {
    if (m.kind === "look") return look(m);
    if (m.kind === "index") {
      index = m.rows.map((r: ShapeRow) => ({ shape: r.shape, poses: r.poses, skin: unpackSkin(r.skin) }));
      return;
    }
    if (m.kind === "could") {
      const only = m.only && new Set(m.only);
      could = last ? couldBe(only ? index.filter((i) => only.has(i.shape)) : index, footprint(last.cut, last.cam), last.cam) : [];
      return say({ kind: "could", id: m.id, need: [...new Set(could.map((c) => c.shape))].filter((s) => !meshes.has(s)) });
    }
    if (m.kind === "fit") {
      for (const r of m.meshes) {
        const mesh = unpackMesh(r.mesh);
        if (mesh) meshes.set(r.shape, mesh);
      }
      const known = could.filter((c) => meshes.has(c.shape));
      const names = new Set(known.map((c) => c.shape));
      return say({ kind: "fit", id: m.id, fitted: last && known.length ? fitShapes(last.cut, last.cam, known, meshes, new Map(index.filter((i) => names.has(i.shape)).map((i) => [i.shape, i.poses]))) : [] });
    }
    const s = readShape(m.meshes);
    say({ kind: "read", id: m.id, shape: s && { size: s.size, poses: s.poses, skin: packSkin(s.skin), mesh: packMesh(s.mesh) } });
  } catch (err) {
    say({ kind: "failed", id: "id" in m ? m.id : 0, why: err instanceof Error ? err.message : String(err) });
  }
});
