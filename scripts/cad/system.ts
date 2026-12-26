// A system's CAD on this PC: `readSystem` (from OrbitParts) or `readStep` (a STEP file) writes a
// folder in cad-work/ with the parts, where each copy sits and the meshes; `openSystem` loads it.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { isConnector, type Inst } from "../../src/lib/check/connections";
import { decodeMeshes, encodeMeshes, type Mesh } from "../../src/lib/model/mesh";
import { topology } from "../../src/lib/model/topology";
import { parseCode } from "../../src/lib/naming/code";
import { looksLikeProduct } from "../../src/lib/review/nameMatch";
import { call } from "./client";

export const WORK = join(__dirname, "..", "..", "cad-work");

export type Bom = {
  id: string;
  key: string | null;
  title: string;
  type: string;
  quantity: number;
  material: string | null;
  onshape_material: string | null;
  process_1: string | null;
  added_processes?: { machine: string | null }[];
  waiting_in_review: boolean;
  status?: string;
  manual?: boolean;
  inventory_item_id?: string | null;
};
type Joint = { name: string; type: string; a: number; b: number; lim?: { turn?: [number, number]; slide?: [number, number] } };
type Saved = {
  system: { id: string | null; robotId?: string; name: string; robot: string; year: number; kind: string };
  parts: Bom[]; // a part's number (1, 2, …) is its place here
  copies: { part: number; mesh: string; t: number[]; b?: number; o?: string }[]; // part number, "file#body", row-major 4x4 in metres, rigid body, the copy's own id
  joints: Joint[];
};
// `item`: this copy as the Assembly page names it (lib/assembly/copies.ts); k: its number among the part's copies.
export type Copy = Inst & { n: number; b?: number; k: number; item: string };
export type System = Saved & { dir: string; made: (n: number) => boolean; name: (n: number) => string; insts: Copy[] };

const safe = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(0, 120);
const byTitle = (a: Bom, b: Bom) => a.title.localeCompare(b.title, "en", { numeric: true });

function save(folder: string, data: Saved, files: Map<string, Uint8Array>): string {
  const dir = join(WORK, safe(folder));
  mkdirSync(join(dir, "meshes"), { recursive: true });
  for (const [name, bytes] of files) writeFileSync(join(dir, "meshes", name), bytes);
  writeFileSync(join(dir, "system.json"), JSON.stringify(data));
  return dir;
}

type Remote = {
  system: Saved["system"] & { id: string };
  model: { keys: string[]; studios: (string | null)[]; placements: { s: number; k: string; t: number[]; b?: number; o?: string }[]; joints: Joint[] };
  parts: Bom[];
};

export async function readSystem(systemId: string): Promise<string> {
  const { system, model, parts } = await call<Remote>("get_system_model", { system_id: systemId });
  parts.sort(byTitle);
  const folder = `${system.year}-${system.robot}-${system.name}`;
  const at = join(WORK, safe(folder), "meshes");
  const files = new Map<string, Uint8Array>();
  // Part Studio files are named by their revision, so one already here is still right.
  const names = model.keys.map((k) => safe(k.replace(/\//g, "_")));
  const wanted = names.flatMap((name, i) => (model.studios[i] && !existsSync(join(at, name)) ? [{ name, url: model.studios[i]! }] : []));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let job = wanted.pop(); job; job = wanted.pop()) {
        const res = await fetch(job.url);
        if (!res.ok) throw new Error(`A 3D file didn't download (${res.status}). Run read again.`);
        const raw = new Uint8Array(await res.arrayBuffer());
        files.set(job.name, raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(gunzipSync(raw)) : raw);
      }
    }),
  );
  const number = new Map(parts.flatMap((p, i) => (p.key ? [[p.key, i + 1] as const] : [])));
  const copies = model.placements.flatMap((p) => {
    const n = number.get(p.k);
    return n ? [{ part: n, mesh: `${names[p.s]}#${p.k.slice(p.k.lastIndexOf(":") + 1)}`, t: p.t, b: p.b, o: p.o }] : [];
  });
  const lost = model.placements.length - copies.length;
  if (lost) console.log(`${lost} placed copies aren't in the BOM and were left out.`);
  return save(folder, { system, parts, copies, joints: model.joints }, files);
}

// A STEP file has names and shapes only (no materials, mates or ids), and every copy is its own
// body: good for trying things out, not for a real setup. Needs `npm i --no-save occt-import-js`.
type StepMesh = { name: string; attributes: { position: { array: number[] } }; index: { array: number[] } };
export async function readStep(file: string): Promise<string> {
  let occt: () => Promise<{ ReadStepFile(b: Uint8Array, o: object): { success: boolean; meshes: StepMesh[] } }>;
  try {
    occt = createRequire(join(process.env.OCCT_DIR ?? __dirname, "x.js"))("occt-import-js");
  } catch {
    throw new Error("Reading STEP needs one more package: npm i --no-save occt-import-js");
  }
  const got = (await occt()).ReadStepFile(readFileSync(file), { linearUnit: "meter", linearDeflectionType: "absolute_value", linearDeflection: 0.0005, angularDeflection: 0.35 });
  if (!got.success) throw new Error("That STEP file couldn't be read.");
  const name = file.split(/[\\/]/).at(-1)!.replace(/\.(step|stp)$/i, "");
  const titles = [...new Set(got.meshes.map((m) => m.name))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const meshes: Mesh[] = got.meshes.map((m, i) => ({ partId: `b${i}`, positions: new Float32Array(m.attributes.position.array), indices: new Uint32Array(m.index.array) }));
  const parts = titles.map((title): Bom => ({ id: title, key: null, title, type: "undefined", quantity: got.meshes.filter((m) => m.name === title).length, material: null, onshape_material: null, process_1: null, waiting_in_review: false }));
  const copies = got.meshes.map((m, i) => ({ part: titles.indexOf(m.name) + 1, mesh: `step#b${i}`, t: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }));
  return save(`step-${name}`, { system: { id: null, name, robot: "STEP file", year: new Date().getFullYear(), kind: "step" }, parts, copies, joints: [] }, new Map([["step", encodeMeshes(meshes)]]));
}

// A copy of a system to test a grouping on: the made parts' names gone, everything shuffled (name order
// is code order, 2026-12-22) and nothing that leads back to the part. The answers stay in the original's folder.
export function blind(sys: System): string {
  const order = sys.parts.map((_, i) => i + 1).sort((a, b) => hash(sys.parts[a - 1].id).localeCompare(hash(sys.parts[b - 1].id)));
  const now = new Map(order.map((n, i) => [n, i + 1]));
  const parts = order.map((n) => ({ ...sys.parts[n - 1], id: "", key: null, title: sys.made(n) ? "made part" : sys.parts[n - 1].title, type: sys.made(n) ? "inhouse" : "cots" }));
  const copies = sys.copies.map((c) => ({ ...c, part: now.get(c.part)! })).sort((a, b) => a.part - b.part);
  const answers = Object.fromEntries(sys.parts.flatMap((p, i) => {
    const c = parseCode(p.title);
    return c && c.group ? [[now.get(i + 1)!, `${c.system}${c.group}${c.sub}`]] : [];
  }));
  writeFileSync(join(sys.dir, "answers.json"), JSON.stringify(answers));
  const dir = `${sys.dir}-blind`;
  cpSync(join(sys.dir, "meshes"), join(dir, "meshes"), { recursive: true });
  writeFileSync(join(dir, "system.json"), JSON.stringify({ system: { ...sys.system, id: null }, parts, copies, joints: sys.joints }));
  return dir;
}
const hash = (s: string) => createHash("sha1").update(s).digest("hex");

export function openSystem(dir: string): System {
  const at = existsSync(join(dir, "system.json")) ? dir : join(WORK, dir);
  if (!existsSync(join(at, "system.json"))) throw new Error(`No system in "${dir}". Run \`npm run cad -- read\` first.`);
  const data = JSON.parse(readFileSync(join(at, "system.json"), "utf8")) as Saved;
  const files = new Map<string, Map<string, Mesh>>();
  const shapes = new Map<string, THREE.BufferGeometry | null>();
  const shape = (ref: string) => {
    if (shapes.has(ref)) return shapes.get(ref)!;
    const [file, body] = [ref.slice(0, ref.lastIndexOf("#")), ref.slice(ref.lastIndexOf("#") + 1)];
    if (!files.has(file)) {
      const raw = readFileSync(join(at, "meshes", file));
      files.set(file, new Map(decodeMeshes(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).map((m) => [m.partId, m])));
    }
    const m = files.get(file)!.get(body);
    let g: THREE.BufferGeometry | null = null;
    if (m) {
      // As the app's mesh worker does it: the BVH reorders the index, then topology reads that.
      g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.boundsTree = new MeshBVH(g);
      g.userData.topology = topology(m.positions, g.index!.array);
    }
    shapes.set(ref, g);
    return g;
  };
  const name = (n: number) => data.parts[n - 1].title;
  const count = new Map<number, number>();
  const insts = data.copies.flatMap((c): Copy[] => {
    const k = (count.get(c.part) ?? 0) + 1;
    count.set(c.part, k);
    const geometry = shape(c.mesh);
    if (!geometry) return [];
    const t = c.t as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    return [{ n: c.part, b: c.b, k, item: `${data.parts[c.part - 1].key ?? data.parts[c.part - 1].id}#${c.o ?? `?${k}`}`, key: String(c.part), name: name(c.part), geometry, matrix: new THREE.Matrix4().set(...t) }];
  });
  // Made here: what the app says, and for a part nobody has set a type on, what its name says.
  const made = (n: number) => {
    const p = data.parts[n - 1];
    if (p.type !== "undefined") return p.type === "inhouse";
    // A team number (1690-25-…) is a part of ours whatever else the name says ("M5 Tapped Hole").
    return /\b169\d-\d\d-/.test(p.title) || (!isConnector(p.title) && !looksLikeProduct(p.title));
  };
  return { ...data, dir: at, name, made, insts };
}
