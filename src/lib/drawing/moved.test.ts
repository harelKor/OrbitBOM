import { ShapeUtils, Vector2 } from "three";
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { type Body, readBodies, type V3 } from "./brep";
import { pocketPlate } from "./fixtures/pocketPlate";
import { hub, sliced, steppedRound, steppedShaft } from "./fixtures/turned";
import { agrees, drawnFrom, moveBody, movedBody, movedMesh, moveExtra, movePart } from "./moved";
import { type Part, readPart } from "./read";

const fixture = (name: string, kind: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/${name}.${kind}.json.gz`, import.meta.url))).toString());

type Mesh = { positions: Float32Array; indices: Uint32Array };
const moveMesh = (m: Mesh, t: V3): Mesh => ({ ...m, positions: m.positions.map((x, i) => x + t[i % 3] / 1000) });
const t: V3 = [12.34, -80.02, 3.5];
const rounded = (v: V3 | null) => v && v.map((x) => Math.round(x * 100) / 100 + 0);
const turned = (b: Body): Body => ({ ...b, faces: b.faces.map((f) => ({ ...f, center: [-f.center[1], f.center[0], f.center[2]] as V3 })), edges: b.edges.map((e) => e.map((p) => [-p[1], p[0], p[2]] as V3)) });

it("knows a part that only moved in its Part Studio, from its geometry and from its mesh", () => {
  for (const { body, mesh } of [pocketPlate(), steppedShaft(), steppedRound()]) {
    expect(rounded(movedBody(body, moveBody(body, t)))).toEqual([12.34, -80.02, 3.5]);
    expect(movedBody(body, body)).toEqual([0, 0, 0]);
    expect(rounded(movedMesh(body, moveMesh(mesh, t)))).toEqual([12.34, -80.02, 3.5]);
    expect(movedMesh(body, mesh)).toEqual([0, 0, 0]);
    expect([agrees(body, mesh), agrees(body, moveMesh(mesh, t))]).toEqual([true, false]);
  }
});

it("takes any change of size, a hole added or a turn for a changed part", () => {
  const { body, mesh } = pocketPlate();
  const bigger = (id: string) => ({ ...body, faces: body.faces.map((f) => (f.id === id ? { ...f, radius: f.radius! + 0.05, area: f.area * 1.02 } : f)) });
  expect(movedBody(body, bigger("bearing"))).toBeNull();
  expect(movedBody(body, turned(body))).toBeNull();
  expect(movedBody(hub(), hub({ seat: 6 }))).toBeNull();
  const shaft = (d: number, len = 20) => sliced([{ len: 10, d: 12 }, { len, d }], 4.2);
  expect(movedMesh(shaft(8).body, shaft(8.05).mesh)).toBeNull();
  expect(movedMesh(shaft(8).body, shaft(8, 20.05).mesh)).toBeNull();
  expect(movedMesh(shaft(8).body, sliced([{ len: 10, d: 12 }, { len: 20, d: 8 }], 4.25).mesh)).toBeNull();
  expect(agrees(shaft(8).body, shaft(8.05).mesh)).toBe(false);
  // A hole more: its rim's corners lie on no edge the drawing knows.
  expect(movedMesh(sliced([{ len: 10, d: 12 }]).body, sliced([{ len: 10, d: 12 }], 1).mesh)).toBeNull();
  expect(movedMesh({ ...body, edges: body.edges.slice(0, -4) }, mesh)).toBeNull();
});

it("knows the geometry a drawing was made from, from a version of it", () => {
  const bodies = [pocketPlate().body, steppedShaft().body, steppedRound().body, hub(), ...["plate", "square-tube", "hex-shaft", "round-tube"].map((n) => readBodies(fixture(n, "bodydetails"), fixture(n, "tessellatededges"))[0])];
  const bare = (p: Part) => JSON.parse(JSON.stringify(p, (k, v) => (k === "axes" ? undefined : v))) as Part;
  for (const b of bodies) {
    const p = readPart(b)!;
    expect([b.id, drawnFrom(p, b), drawnFrom(bare(p), b), drawnFrom(p, moveBody(b, t))]).toEqual([b.id, true, true, true]);
    const bigger: Body = { ...b, edges: b.edges.map((e) => e.map((q) => q.map((x) => x * 1.02) as V3)) };
    expect([b.id, drawnFrom(p, bigger), drawnFrom(bare(p), bigger)]).toEqual([b.id, false, false]);
  }
  const { body } = pocketPlate();
  const hole = (r: number) => ({ ...body, faces: body.faces.map((f) => (f.id === "m5-0" ? { ...f, radius: r } : f)) });
  expect(drawnFrom(readPart(body)!, hole(2.5))).toBe(false);
  expect(drawnFrom(readPart(body)!, { ...body, faces: body.faces.filter((f) => f.id !== "m5-0") })).toBe(false);
});

// A 120 × 80 × 6 plate of round holes, its corners rounded (a quarter turn, `r`), chamfered or gently
// curved, with the mesh as coarse as the model's (0.35 rad).
type Pt2 = [number, number];
function cornered(r: number, how: "round" | "chamfer" | "shallow", grid: Pt2 = [2, 2]): { body: Body; mesh: Mesh } {
  const [W, H, T] = [120, 80, 6];
  const centres: [Pt2, number][] = [[[W - r, r], -Math.PI / 2], [[W - r, H - r], 0], [[r, H - r], Math.PI / 2], [[r, r], Math.PI]];
  // `turn`: how far the corner's arc goes; a shallow one bows out only a little between the same ends.
  const corner = ([c, a0]: [Pt2, number], step: number): Pt2[] => {
    const at = (a: number, R = r, o = c): Pt2 => [o[0] + R * Math.cos(a), o[1] + R * Math.sin(a)];
    const [p, q] = [at(a0), at(a0 + Math.PI / 2)];
    if (how === "chamfer") return [p, q];
    if (how === "round") return Array.from({ length: Math.ceil(Math.PI / 2 / step) + 1 }, (_, i, all = Math.ceil(Math.PI / 2 / step)) => at(a0 + (Math.PI / 2) * (i / all)));
    const half = 0.15; // rad
    const R = Math.hypot(q[0] - p[0], q[1] - p[1]) / 2 / Math.sin(half);
    const mid = a0 + Math.PI / 4;
    const o: Pt2 = [(p[0] + q[0]) / 2 - R * Math.cos(half) * Math.cos(mid), (p[1] + q[1]) / 2 - R * Math.cos(half) * Math.sin(mid)];
    const n = Math.ceil((2 * half) / step);
    return Array.from({ length: n + 1 }, (_, i) => at(mid - half + 2 * half * (i / n), R, o));
  };
  const outline = (step: number) => centres.flatMap((c) => corner(c, step));
  const ring = (c: Pt2, n: number): Pt2[] => Array.from({ length: n }, (_, i) => [c[0] + 2.1 * Math.cos((2 * Math.PI * i) / n), c[1] + 2.1 * Math.sin((2 * Math.PI * i) / n)]);
  const holes = Array.from({ length: grid[0] * grid[1] }, (_, i): Pt2 => [15 + (90 * (i % grid[0])) / Math.max(1, grid[0] - 1), 15 + (50 * Math.floor(i / grid[0])) / Math.max(1, grid[1] - 1)]);
  const lines = centres.map((c) => corner(c, 0.1));
  const flat = (z: number): V3[][] => [
    ...lines.map((l) => l.map((p): V3 => [...p, z])),
    ...lines.map((l, i): V3[] => [[...l[l.length - 1], z], [...lines[(i + 1) % 4][0], z]]),
    ...holes.map((c) => ((l) => [...l, l[0]])(ring(c, 63)).map((p): V3 => [...p, z])),
  ];
  const [outer, rims] = [outline(0.35), holes.map((c) => ring(c, 18))];
  const all = [outer, ...rims];
  const pts = all.flat();
  const positions: number[] = [];
  const indices: number[] = [];
  let sum = 0;
  const tri = (...ps: V3[]) => {
    indices.push(...ps.map((p) => positions.push(...p.map((x) => x / 1000)) / 3 - 1));
    const [u, v] = [ps[1], ps[2]].map((p) => p.map((x, i) => x - ps[0][i]));
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  };
  for (const [a, b, c] of ShapeUtils.triangulateShape(outer.map((p) => new Vector2(...p)), rims.map((r) => r.map((p) => new Vector2(...p))))) for (const z of [0, T]) tri([...pts[a], z], [...pts[b], z], [...pts[c], z]);
  for (const l of all) l.forEach((p, i) => ((q) => (tri([...p, 0], [...q, 0], [...q, T]), tri([...p, 0], [...q, T], [...p, T])))(l[(i + 1) % l.length]));
  const edges = [...flat(0), ...flat(T), ...lines.flatMap((l): V3[][] => [l[0], l[l.length - 1]].map((p) => [[...p, 0], [...p, T]]))];
  return { body: { id: "c", name: "c", edges, faces: [{ id: "f", type: "PLANE", area: sum, concave: false, dir: [0, 0, 1], loops: 1, center: [0, 0, 0] }] }, mesh: { positions: new Float32Array(positions), indices: new Uint32Array(indices) } };
}

it("takes a rounded corner made a chamfer for a changed part, and a gently curved one for itself", () => {
  const round = cornered(6, "round");
  expect(rounded(movedMesh(round.body, moveMesh(round.mesh, t)))).toEqual([12.34, -80.02, 3.5]);
  expect(movedMesh(round.body, moveMesh(cornered(6, "chamfer").mesh, t))).toBeNull();
  expect(movedMesh(cornered(6, "chamfer").body, round.mesh)).toBeNull();
  const shallow = cornered(6, "shallow");
  expect(rounded(movedMesh(shallow.body, moveMesh(shallow.mesh, t)))).toEqual([12.34, -80.02, 3.5]);
});

it("compares a plate of many holes", () => {
  const { body, mesh } = cornered(6, "round", [12, 8]);
  expect(rounded(movedMesh(body, moveMesh(mesh, t)))).toEqual([12.34, -80.02, 3.5]);
  // One hole of the 96 a little bigger.
  const own = body.edges.length - 1;
  const at = body.edges.findIndex((e, i) => i < own && e.length > 50);
  const c = body.edges[at].slice(1).reduce((s, p) => s.map((x, i) => x + p[i] / (body.edges[at].length - 1)) as V3, [0, 0, 0] as V3);
  const wider = body.edges.map((e, i) => (i === at ? e.map((p): V3 => [c[0] + (p[0] - c[0]) * 1.03, c[1] + (p[1] - c[1]) * 1.03, p[2]]) : e));
  expect(movedMesh({ ...body, edges: wider }, mesh)).toBeNull();
});

it("moves the drawing's own record of where the part stands", () => {
  const { body } = pocketPlate();
  const part = readPart(body)!;
  const where = (p: typeof part) => (p.kind === "plate" ? [p.front, p.side].flatMap((v) => v.axes!.o) : []).map((x) => Math.round(x * 100) / 100);
  expect(where(movePart(part, t))).toEqual(where(readPart(moveBody(body, t))!));
  expect(where(movePart(part, t))).not.toEqual(where(part));
  const [x] = moveExtra([{ key: "a", dir: [0, 0, 1], right: [1, 0, 0], sec: { name: "A", at: 5, w: 1, h: 1, o: [0, 0], lines: [], cut: [], holes: [] } }], t)!;
  expect(x.sec!.at).toBeCloseTo(8.5);
  expect(x.sec!.o[0]).toBeCloseTo(12.34);
});
