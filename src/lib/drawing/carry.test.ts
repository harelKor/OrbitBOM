import { expect, it } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import { carryEdits } from "./carry";
import { checksLeft, drawingChecks } from "./checks";
import { sliced, steppedShaft } from "./fixtures/turned";
import { pocketPlate } from "./fixtures/pocketPlate";
import { applyEdits, dimLabel, partDrawing } from "./layout";
import { confirmLook, settled } from "./look";
import { drawingFromResponse } from "./download";
import { drawingSvg } from "./svg";
import { type Part, readPart } from "./read";
import { sizesOff } from "./sizes";

type Slices = Parameters<typeof sliced>[0];
const shaft = (s: Slices) => readPart(sliced(s, 4.32).body)!;
const base: Slices = [{ len: 12, d: 8 }, { len: 60, hex: 12.7 }, { len: 6, d: 12 }, { len: 10, d: 8 }];
const old = readPart(steppedShaft().body)!;
const by = (p: Part, e: DrawingEdits) => Object.fromEntries(applyEdits(partDrawing(p, { name: "" }), e).dims.map((d) => [d.id, dimLabel(d)]));

it("keeps a tolerance on its own step when another is added before it", () => {
  const edits: DrawingEdits = { tol: { "dim:step-d:1": [0.02, 0] }, hidden: ["dim:step-l:1"], qa: ["dim:step-d:1"], shift: { "dim:step-d:1": [0, 4] } };
  // A Ø10 step cut into the hex's left end: Ø12 is the third step now.
  const now = shaft([base[0], { len: 5, d: 10 }, { len: 55, hex: 12.7 }, base[2], base[3]]);
  const e = carryEdits({ part: old }, { part: now }, edits);
  expect(e).toEqual({ tol: { "dim:step-d:2": [0.02, 0] }, hidden: ["dim:step-l:2"], qa: ["dim:step-d:2"], shift: { "dim:step-d:2": [0, 4] } });
  expect(by(now, e)["dim:step-d:2"]).toBe("Ø12 +0.02/0");
});

it("lists a step's edits when the step is gone, or its size changed", () => {
  const edits: DrawingEdits = { tol: { "dim:step-d:1": [0.02, 0] }, text: { "dim:step-l:1": "6 min" }, shift: { "dim:step-d:0": [0, 3] } };
  const gone = carryEdits({ part: old }, { part: shaft([base[0], base[1], { len: 7, d: 11 }, base[3]]) }, edits);
  expect(gone.tol).toEqual({});
  expect(gone.text).toEqual({});
  expect(gone.look).toEqual([{ id: "gone:dim:step-d:1", was: "Step Ø: Ø12 +0.02/0" }, { id: "gone:dim:step-l:1", was: "Step length: 6 min" }].sort((a, b) => gone.look!.findIndex((x) => x.id === a.id) - gone.look!.findIndex((x) => x.id === b.id)));
  const longer = carryEdits({ part: old }, { part: shaft([base[0], base[1], { len: 9, d: 12 }, base[3]]) }, edits);
  expect(longer.text).toEqual({ "dim:step-l:1": "6 min" });
  expect(longer.look?.map((x) => x.id).sort()).toEqual(["dim:step-d:1", "dim:step-l:1"]);
  // The two Ø8 ends are told apart by where they are.
  expect(longer.shift).toEqual({ "dim:step-d:0": [0, 3] });
});

it("counts what needs a look until it's confirmed or changed", () => {
  const edits: DrawingEdits = { look: [{ id: "dim:length", was: "88" }, { id: "gone:dim:step-d:9", was: "Ø5" }], checks: ["look"] };
  const line = (e: DrawingEdits) => drawingChecks(old, e, ["lathe"]).find((c) => c.id === "look");
  expect(line(edits)?.done).toBe(false);
  expect(checksLeft(old, edits, ["lathe"])).toBe(checksLeft(old, {}, ["lathe"]) + 1);
  expect(line(confirmLook(edits))).toBeUndefined();
  expect(settled(edits, { ...edits, text: { "dim:length": "88.5" } }).look).toEqual([{ id: "gone:dim:step-d:9", was: "Ø5" }]);
  expect(settled(edits, { ...edits, qa: ["dim:length"] }).look).toHaveLength(2);
  // Moving a size out of the way isn't checking it; measuring somewhere else, or typing over it, is.
  expect(settled(edits, { ...edits, shift: { "dim:length": [0, 4] }, moved: { "dim:length": [9, 9] } }).look).toHaveLength(2);
  const dim = { id: "d1", a: { v: "side", p: [0, 0] }, b: { v: "side", p: [12, 0] }, dir: "h", off: 8 } as NonNullable<DrawingEdits["dims"]>[number];
  const note = { id: "n1", text: "M5", at: [0, 0], off: [5, 5], ref: { v: "side", p: [0, 0] } } as NonNullable<DrawingEdits["added"]>[number];
  const own: DrawingEdits = { dims: [dim], added: [note], look: [{ id: "d1", was: "12" }, { id: "n1", was: "M5" }] };
  const left = (e: Partial<DrawingEdits>) => settled(own, { ...own, ...e }).look?.map((x) => x.id);
  expect(left({ dims: [{ ...dim, off: 14, tx: 3 }], added: [{ ...note, at: [1, 1], off: [9, 9] }] })).toEqual(["d1", "n1"]);
  expect(left({ dims: [{ ...dim, b: { v: "side", p: [20, 0] } }] })).toEqual(["n1"]);
  expect(left({ added: [{ ...note, text: "M6" }] })).toEqual(["d1"]);
  expect(left({ dims: [] })).toEqual(["n1"]);
});

it("prints how many sizes nobody has checked, until they are", () => {
  const sheet = (edits: DrawingEdits) => drawingSvg(drawingFromResponse({ part: old, edits, title: { name: "Shaft" }, outdated: false, others: [], fitParts: [] }));
  const look = [{ id: "dim:length", was: "88" }, { id: "gone:dim:step-d:9", was: "Ø5" }];
  expect(sheet({ look })).toContain("2 sizes not checked, ask CAD");
  expect(sheet({ look: look.slice(1) })).toContain("1 size not checked, ask CAD");
  expect(sheet(confirmLook({ look }))).not.toContain("not checked");
});

it("follows a hand dimension's corners, and lists one whose end is on nothing now", () => {
  const { body } = pocketPlate();
  const plate = readPart(body)!;
  if (plate.kind !== "plate") throw new Error(plate.kind);
  // The sheet's left may be the part's right.
  const [left, inward, far] = plate.front.axes!.h[0] > 0 ? [20, 2, 100] : [80, -2, 0];
  // The pocket's left wall, 20 from the plate's left edge, and the pocket's own width typed over.
  const dims: DrawingEdits["dims"] = [
    { id: "d1", a: { v: "front", p: [0, 0] }, b: { v: "front", p: [20, 10] }, dir: "h", off: 8 },
    { id: "d2", a: { v: "front", p: [20, 10] }, b: { v: "front", p: [80, 10] }, dir: "h", off: 8, text: "60 H8" },
  ];
  expect(carryEdits({ part: plate }, { part: plate }, { dims }).look).toBeUndefined();
  // The pocket's left wall 2 mm further in.
  const wall = { ...body, edges: body.edges.map((e) => e.map((p) => (Math.abs(p[0] - left) < 0.01 && p[1] > 9.9 && p[1] < 50.1 && p[2] > 4.9 ? ([left + inward, p[1], p[2]] as typeof p) : p))) };
  const now = readPart(wall)!;
  const e = carryEdits({ part: plate }, { part: now }, { dims });
  expect(e.look).toEqual([{ id: "d1", was: "20" }, { id: "d2", was: "60 H8" }]);
  // A plate that only got longer at the far side keeps the dimensions it still has.
  const longer = { ...body, edges: body.edges.map((x) => x.map((p) => (p[0] === far ? ([far ? 110 : -10, p[1], p[2]] as typeof p) : p))) };
  expect(carryEdits({ part: plate }, { part: readPart(longer)! }, { dims }).look).toBeUndefined();
  const whole: DrawingEdits["dims"] = [{ id: "d3", a: { v: "front", p: [0, 60] }, b: { v: "front", p: [100, 60] }, dir: "h", off: -8 }];
  const grown = carryEdits({ part: plate }, { part: readPart(longer)! }, { dims: whole });
  expect(grown.dims![0].b.p[0]).toBeCloseTo(110);
  expect(grown.look).toEqual([{ id: "d3", was: "100" }]);
});

it("lists a retyped size when the size under it changed", () => {
  const thick = (z: number) => ({ ...pocketPlate().body, edges: pocketPlate().body.edges.map((e) => e.map((p) => (p[2] === 10 ? ([p[0], p[1], z] as typeof p) : p))) });
  const [a, b] = [readPart(thick(10))!, readPart(thick(9))!];
  const e = carryEdits({ part: a }, { part: b }, { text: { "dim:thickness": "10 plate" }, tol: { "dim:overall-x": [0.1, -0.1] } });
  expect(e.look).toEqual([{ id: "dim:thickness", was: "Thickness: 10 plate" }]);
});

it("checks the sheet's sizes against the 3D model's, allowing for its flats", () => {
  for (const { body, mesh } of [pocketPlate(), steppedShaft(), sliced([{ len: 100, d: 60 }], 50)]) {
    const p = readPart(body)!;
    expect(sizesOff(p, mesh)).toBe(false);
    expect(sizesOff(p, { positions: mesh.positions.map((x) => x + 0.3) })).toBe(false); // elsewhere in its studio
  }
  const { body, mesh } = pocketPlate();
  const p = readPart(body)!;
  if (p.kind !== "plate") throw new Error(p.kind);
  expect(sizesOff({ ...p, thickness: 5 }, mesh)).toBe(true);
  expect(sizesOff(readPart(sliced([{ len: 12, d: 8 }, { len: 61, hex: 12.7 }], 4.32).body)!, sliced([{ len: 12, d: 8 }, { len: 60, hex: 12.7 }], 4.32).mesh)).toBe(true);
  // Drawn before views kept their directions: nothing to measure along.
  expect(sizesOff({ ...p, thickness: 5, front: { ...p.front, axes: undefined } }, mesh)).toBe(false);
});

// The plate with some of its four M5 holes at another size, or gone.
const drilled = (sizes: Record<string, number | null>) => {
  const { body } = pocketPlate();
  const about = (e: (typeof body.edges)[number], id: string) => {
    const c = body.faces.find((f) => f.id === id)!.center;
    return e.length > 2 && e.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 3);
  };
  const edges = body.edges.filter((e) => !Object.keys(sizes).some((id) => about(e, id)));
  return readPart({ ...body, edges, faces: body.faces.flatMap((f) => (sizes[f.id] === undefined ? [f] : sizes[f.id] === null ? [] : [{ ...f, radius: sizes[f.id]! / 2 }])) })!;
};
const M5 = ["m5-0", "m5-1", "floor-m5-0"];
const holeRef = (p: Part, hole: string) => {
  if (p.kind !== "plate") throw new Error(p.kind);
  return { v: "front", hole, p: p.front.holes.find((h) => h.faceId === hole)!.at };
};

it("asks about a counted Ø note when one of its holes changed or went, and stops counting that hole", () => {
  const was = drilled({});
  const note = { id: "n1", text: "", dia: true, at: [0, 0], off: [10, 10], ref: holeRef(was, M5[0]) } as unknown as NonNullable<DrawingEdits["added"]>[number];
  const edits: DrawingEdits = { added: [note], points: { n1: M5.slice(1).map((h) => holeRef(was, h)) } };
  const said = (p: Part, e: DrawingEdits) => applyEdits(partDrawing(p, { name: "" }), e).notes.find((n) => n.id === "n1")!.text;
  expect(said(was, edits)).toBe("3× Ø4.2");
  for (const sizes of [{ "m5-0": 6.5 }, { "m5-1": 6.5 }, { "m5-1": null }] as Record<string, number | null>[]) {
    const now = drilled(sizes);
    const e = carryEdits({ part: was }, { part: now }, edits);
    expect(e.look).toEqual([{ id: "n1", was: "3× Ø4.2" }]);
    expect(said(now, e)).toBe("2× Ø4.2");
  }
  // Every one of them went the same way: it reads the new size by itself.
  const all = drilled(Object.fromEntries(M5.map((h) => [h, 6.5])));
  const e = carryEdits({ part: was }, { part: all }, edits);
  expect(e.look).toBeUndefined();
  expect(said(all, e)).toBe("3× Ø6.5");
  // Its words were typed: they were about the old size.
  expect(carryEdits({ part: was }, { part: all }, { ...edits, added: [{ ...note, text: "3× M5 tapped" }] }).look).toEqual([{ id: "n1", was: "3× M5 tapped" }]);
  expect(carryEdits({ part: was }, { part: drilled({}) }, edits).look).toBeUndefined();
});

it("asks about a size with a tolerance, a QA mark or added words when its number changed", () => {
  const thick = (z: number) => ({ ...pocketPlate().body, edges: pocketPlate().body.edges.map((e) => e.map((p) => (p[2] === 10 ? ([p[0], p[1], z] as typeof p) : p))) });
  const [a, b] = [readPart(thick(10))!, readPart(thick(9))!];
  const look = (e: DrawingEdits, same = false) => carryEdits({ part: a }, { part: same ? readPart(thick(10.01))! : b }, e, same).look?.map((x) => x.id);
  expect(look({ tol: { "dim:thickness": [0.1, 0] } })).toEqual(["dim:thickness"]);
  expect(look({ qa: ["dim:thickness"] })).toEqual(["dim:thickness"]);
  expect(look({ after: { "dim:thickness": "typ" } })).toEqual(["dim:thickness"]);
  expect(look({ shift: { "dim:thickness": [0, 3] } })).toBeUndefined();
  // Read again by a newer reader: only the last digit.
  expect(look({ tol: { "dim:thickness": [0.1, 0] } }, true)).toBeUndefined();
});

it("keeps a tube's dimension on its own side when the sides are numbered the other way, and never across two", () => {
  const side = (w: [number, number, number], holes: [string, number][]) => ({ w: 100, h: 30, lines: [[[0, 0], [100, 0], [100, 30], [0, 30], [0, 0]]] as [number, number][][], holes: holes.map(([faceId, x]) => ({ faceId, at: [x, 15] as [number, number], d: 5 })), axes: { w, h: [1, 0, 0] as [number, number, number], o: [0, 0] as [number, number] } });
  const tube = (...long: ReturnType<typeof side>[]): Part => ({ kind: "square-tube", size: [30, 30], wall: 2, length: 100, long, end: { w: 30, h: 30, lines: [], holes: [], axes: { w: [1, 0, 0], h: [0, 1, 0], o: [0, 0] } } });
  const [top, front]: [number, number, number][] = [[0, 0, 1], [0, 1, 0]];
  const was = tube(side(top, [["a", 10], ["b", 50], ["c", 90]]), side(front, [["d", 20], ["e", 60]]));
  const dims: DrawingEdits["dims"] = [{ id: "d1", a: { v: "long1", p: [20, 15], hole: "d" }, b: { v: "long1", p: [60, 15], hole: "e" }, dir: "h", off: 8 }];
  // Two holes more in the front: it's the first side now.
  const swapped = tube(side(front, [["d", 20], ["e", 60], ["f", 80], ["g", 95]]), side(top, [["a", 10], ["b", 50], ["c", 90]]));
  const e = carryEdits({ part: was }, { part: swapped }, { dims });
  expect(e.dims![0]).toMatchObject({ a: { v: "long0", hole: "d" }, b: { v: "long0", hole: "e" } });
  expect(e.look).toBeUndefined();
  expect(by(swapped, e).d1).toBe("40");
  // Hole e is drilled through the top now.
  const moved = tube(side(top, [["a", 10], ["b", 50], ["c", 90], ["e", 70]]), side(front, [["d", 20]]));
  const m = carryEdits({ part: was }, { part: moved }, { dims });
  expect([m.dims![0].a.v, m.dims![0].b.v]).toEqual(["long1", "long1"]);
  expect(m.dims![0].b.hole).toBeUndefined();
  expect(m.look).toEqual([{ id: "d1", was: "40" }]);
});
