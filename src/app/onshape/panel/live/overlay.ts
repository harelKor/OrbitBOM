"use client";

import type { RobotModel } from "@/lib/model/build";
import { edgePositions } from "@/lib/model/edges";
import { meshesFromTessellation, type Appearance, type Paint, type Tessellation } from "@/lib/model/mesh";
import type { DrawItem, DrawShape, PartFrom } from "@/lib/panel/bridge";
import { multiply } from "@/lib/panel/near";
import type { FileAt, Job, Kept, Near, NearPart, Reply } from "./shapesWorker";
import type { Ask, Bridge } from "./useBridge";

export { multiply };
export type { FileAt, Kept, Near, NearPart };

// Shapes to draw over Onshape's model (extension/onshape.js), and sending them. Two sources: OrbitParts' kept meshes,
// read from R2 through the browser's cache, and Onshape itself, asked by the member's own page. Neither costs the team's
// yearly calls.

// A few workers at most, gone when there's nothing left to read.
const WORKERS = 3;
type Waiting = { job: Job; answer: (r: Reply) => boolean; fail: (e: Error) => void }; // `answer` says whether it was the last one
const queue: Waiting[] = [];
let live = 0;
let count = 0;
type NewJob = Job extends infer J ? (J extends Job ? Omit<J, "n"> : never) : never;
function start(job: NewJob, answer: Waiting["answer"], fail: Waiting["fail"]) {
  queue.push({ job: { ...job, n: ++count } as Job, answer, fail });
  if (live >= WORKERS) return;
  live++;
  const worker = new Worker(new URL("./shapesWorker.ts", import.meta.url), { type: "module" });
  let now: Waiting | undefined;
  const next = () => {
    now = queue.shift();
    if (now) return worker.postMessage(now.job);
    worker.terminate();
    live--;
  };
  worker.onmessage = (e: MessageEvent<Reply>) => {
    if (!now || e.data.n !== now.job.n) return;
    if (e.data.failed) now.fail(new Error(e.data.failed));
    else if (!now.answer(e.data)) return;
    next();
  };
  worker.onerror = (e) => {
    e.preventDefault?.();
    now?.fail(new Error("A 3D file couldn't be read."));
    next();
  };
  next();
}

// Read files are kept a while, the last ones used: a system turned off and on again, a page drawn again.
const KEEP_BYTES = 60_000_000;
const files = new Map<string, { shapes: Promise<Map<string, Kept>>; bytes: number }>(); // by the file's key: a mesh file never changes
const bytesOf = (k: Kept) => k.positions.byteLength + k.index.byteLength + k.edges.byteLength;
export function readFile({ url, key }: FileAt): Promise<Map<string, Kept>> {
  const had = files.get(key);
  if (had) {
    files.delete(key); // to the end: the last used
    files.set(key, had);
    return had.shapes;
  }
  const shapes = new Promise<Map<string, Kept>>((ok, no) =>
    start({ kind: "file", url: new URL(url, location.href).href, key }, (r) => (ok(new Map(r.shapes)), true), no),
  );
  const entry = { shapes, bytes: 0 };
  files.set(key, entry);
  shapes.then(
    (m) => {
      entry.bytes = [...m.values()].reduce((n, k) => n + bytesOf(k), 0);
      let all = [...files.values()].reduce((n, f) => n + f.bytes, 0);
      for (const [k, f] of files) {
        if (all <= KEEP_BYTES) break;
        if (!f.bytes || f === entry) continue;
        files.delete(k);
        all -= f.bytes;
      }
    },
    () => files.delete(key), // asked again next time
  );
  return shapes;
}

export type Look = Extract<DrawItem, { mask?: false }> extends infer T ? Omit<T & object, "shape" | "t"> | { mask: true } : never;
type Model = Pick<RobotModel, "studios" | "keys" | "placements">;
export const partIdOf = (k: string) => k.slice(k.lastIndexOf(":") + 1);
export const shapeIdOf = (fileKey: string, partId: string) => `${fileKey}#${partId}`;
export const copyOf = (id: string, k: Kept): DrawShape => ({ id, positions: k.positions.slice(), index: k.index.slice(), edges: k.edges.slice() });

// A kept model's parts as shapes and items. `look`: how each placed part is drawn, or null to leave it out (its file is
// then not even read). `at`: where the model stands in the open tab, when that isn't the same frame (4x4 row-major, metres).
// Each call gives fresh copies of the numbers: sending a drawing hands them over.
export async function drawingOf(model: Model, look: (p: RobotModel["placements"][number]) => Look | null, at?: number[]): Promise<{ shapes: DrawShape[]; items: DrawItem[]; looks: Map<string, Appearance>; paints: Map<string, Paint[]>; failed: number }> {
  const wanted = model.placements.flatMap((p) => {
    const l = model.studios[p.s] ? look(p) : null;
    return l ? [{ p, l }] : [];
  });
  const studios = [...new Set(wanted.map((w) => w.p.s))];
  const read = new Map(await Promise.all(studios.map(async (s) => [s, await readFile({ url: model.studios[s]!, key: model.keys[s] }).catch(() => null)] as const)));
  const shapes = new Map<string, DrawShape>();
  const looks = new Map<string, Appearance>(); // by shape: its colour in the CAD, when it has one
  const paints = new Map<string, Paint[]>(); // and its painted faces
  const items: DrawItem[] = [];
  for (const { p, l } of wanted) {
    const mesh = read.get(p.s)?.get(partIdOf(p.k));
    if (!mesh) continue;
    const id = shapeIdOf(model.keys[p.s], partIdOf(p.k));
    if (!shapes.has(id)) shapes.set(id, copyOf(id, mesh));
    if (mesh.look) looks.set(id, mesh.look);
    if (mesh.paint) paints.set(id, mesh.paint);
    items.push({ ...l, shape: id, t: at ? multiply(at, p.t) : p.t } as DrawItem);
  }
  return { shapes: [...shapes.values()], items, looks, paints, failed: [...read.values()].filter((x) => !x).length };
}

// Parts as Onshape has them right now, in the same fineness as the kept ones. Without `partIds`: the whole Part Studio.
// A few seconds for a big one.
const FINENESS = "angleTolerance=0.35&chordTolerance=0.0005&outputFacetNormals=false&outputVertexNormals=false";
export type StudioAt = Omit<PartFrom, "partId">;
export const studioPath = (s: StudioAt) => `d/${s.did}/${s.wvm}/${s.wvmid}/e/${s.eid}`;
export async function fromOnshape(ask: Ask, s: StudioAt, partIds?: string[]): Promise<Map<string, Kept>> {
  const more = `${s.configuration ? `&configuration=${encodeURIComponent(s.configuration)}` : ""}${(partIds ?? []).map((id) => `&partId=${encodeURIComponent(id)}`).join("")}`;
  const sent = (await ask("call", { method: "GET", path: `/partstudios/${studioPath(s)}/tessellatedfaces?${FINENESS}${more}` })) as Tessellation;
  return new Map(meshesFromTessellation(sent).map((m) => [m.partId, { positions: m.positions, index: m.indices, edges: edgePositions(m.positions, m.indices) }]));
}

// The parts of `others` nearest to `part`, nearest first, `on` called each time one more is measured. Ends by itself
// after a while: two big parts lying along each other can take very long. `others` come nearest box first.
const NEAR_MS = 12_000;
export function nearest(part: Kept & { t: number[] }, others: NearPart[], most: number, on: (list: Near[], done: boolean) => void): () => void {
  const worker = new Worker(new URL("./shapesWorker.ts", import.meta.url), { type: "module" });
  let found: Near[] = [];
  const end = (say: boolean) => {
    clearTimeout(late);
    worker.terminate();
    if (say) on(found, true);
  };
  const late = setTimeout(() => end(true), NEAR_MS);
  worker.onerror = () => end(true);
  worker.onmessage = (e: MessageEvent<Reply>) => {
    found = e.data.near ?? found;
    if (e.data.done || e.data.failed) end(true);
    else on(found, false);
  };
  worker.postMessage({ kind: "near", n: 0, part: { positions: part.positions, index: part.index, t: part.t }, others: others.map((o) => ({ ...o, url: new URL(o.url, location.href).href })), most } satisfies Job);
  return () => end(false);
}

// One of a page's drawings over the model, which remembers what it sent: a shape goes once, after that only the items
// (a strength, a colour, a place). onshape.js lets go of the shapes no item uses, and so does this.
export class Layer {
  private sent = new Set<string>();
  private eid = "";
  constructor(
    private tell: Bridge["tell"],
    private name: string,
  ) {}
  has = (id: string) => this.sent.has(id);
  // `shapeOf`: a shape it doesn't have yet, as numbers it may keep (`copyOf`); an item with none is left out.
  draw(eid: string, items: DrawItem[], shapeOf: (id: string) => DrawShape | null | undefined) {
    const shapes = new Map<string, DrawShape>();
    const ready = items.filter((i) => {
      if (this.sent.has(i.shape) || shapes.has(i.shape)) return true;
      const s = shapeOf(i.shape);
      if (s) shapes.set(i.shape, s);
      return !!s;
    });
    if (!ready.length && !this.sent.size) return;
    this.eid = eid;
    this.tell({ type: "draw", layer: this.name, eid, shapes: [...shapes.values()], items: ready });
    this.sent = new Set(ready.map((i) => i.shape));
  }
  clear() {
    if (this.sent.size) this.tell({ type: "draw", layer: this.name, eid: this.eid, shapes: [], items: [] });
    this.sent.clear();
  }
  // Everything was taken off the model from outside (the window was closed): send all of it next time.
  forget() {
    this.sent.clear();
  }
}
